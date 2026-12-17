use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::webview::NewWindowResponse;
use tauri::{Emitter, Manager, RunEvent, WebviewWindowBuilder, WindowEvent};

use crate::commands::{specta_builder, AppState};
use crate::gpu::{spawn_clean_restart, AppliedGpuRuntime};
#[cfg(not(target_os = "linux"))]
use crate::theme::{handle_system_theme_update, SystemTheme};
use crate::theme::{apply_window_theme, detect_initial_system_theme, start_system_theme_watcher};
use crate::webview_hardening::{
    apply_webview_background_color, configure_platform_webview, initial_window_background_color,
    is_allowed_app_navigation, resolve_effective_theme,
};

fn reveal_main_window<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    revealed: &AtomicBool,
    should_maximize: bool,
) {
    if revealed.swap(true, Ordering::SeqCst) {
        return;
    }
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if should_maximize {
        let _ = win.maximize();
    }
    if let Err(err) = win.show() {
        log::warn!("[window] Failed to show main window: {err}");
    }
    let _ = win.set_focus();
}

/// 在 `R: tauri::Runtime` 泛型抽象下组装并运行 Tauri 桌面应用，严格隔离 Wry 与 CEF 后端差异（架构约束 D1）。
pub fn run_app<R: tauri::Runtime>(builder: tauri::Builder<R>, applied_gpu: AppliedGpuRuntime) {
    #[cfg(all(target_os = "linux", feature = "runtime-wry"))]
    {
        // Why: tao 在初始化 GTK 时以 `argv[0]` 冻结 `g_prgname` 且不调用 `g_application_run()`，
        // 导致 GTK3 Wayland 的 `xdg_toplevel.set_app_id` 始终发送二进制名 `bbk-cappuccino-desktop`。
        // 在构建 Tauri 运行时（`gtk::init()`）前显式设定 `prgname` 为应用 `identifier`，
        // 使 Wayland 合成器按 `io.github.rainafterlabs.bbk-cappuccino.desktop` 匹配窗口图标，
        // 同时无需开启 `enableGTKAppId` 即可避免 D-Bus 单实例锁阻塞 GPU 切换重启。
        webkit2gtk::glib::set_prgname(Some(crate::linux_desktop::window_id()));
        if let Err(err) = crate::linux_desktop::integrate() {
            eprintln!("[linux:desktop] {err}");
        }
    }

    let specta = specta_builder::<R>();

    let app = builder
        .plugin(
            // Why: 同时保留终端输出与 Webview 日志事件目标，使前端设置页日志视图能够通过 attachLogger 实时展示 Rust 侧运行日志。
            tauri_plugin_log::Builder::new()
                .clear_targets()
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Stdout,
                ))
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Webview,
                ))
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(specta.invoke_handler())
        .setup(move |app| {
            // Why: 必须在 `.setup` 内通过 `app.path().app_data_dir()` 取得平台规范应用数据目录后再构造 AppState，确保不硬编码用户目录。
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("resolve app_data_dir: {e}"))?;
            std::fs::create_dir_all(&data_dir)?;

            let initial_system_theme = detect_initial_system_theme(app.handle());
            let (raw_state, mut theme_pref_rx) =
                AppState::new(data_dir, applied_gpu.clone(), initial_system_theme);
            let app_state = Arc::new(raw_state);
            let initial_settings = app_state.settings.get();
            let initial_window_state = app_state.window_state.get();
            let is_p0_bench = std::env::var("BBK_P0_BENCH").ok().as_deref() == Some("1");
            let effective_theme =
                resolve_effective_theme(&initial_settings.theme, initial_system_theme);
            let initial_bg =
                initial_window_background_color(effective_theme, &initial_settings.lighting_preset);

            // Why: 在 setup 阶段通过 WebviewWindowBuilder 创建主窗口，以便在首个页面加载前注入持久化尺寸、
            // 原生主题背景色、缩放禁用、导航/新窗口锁死及 macOS 融合标题栏，彻底消除冷启动白屏与网页特征。
            let win_config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or_else(|| "missing main window config in tauri.conf.json".to_string())?;
            let (init_w, init_h) = if is_p0_bench {
                (1920.0, 1080.0)
            } else {
                (initial_window_state.width, initial_window_state.height)
            };

            #[allow(unused_mut)]
            let mut win_builder = WebviewWindowBuilder::from_config(app, &win_config)?
                .inner_size(init_w, init_h)
                .visible(false)
                .background_color(initial_bg)
                .zoom_hotkeys_enabled(false)
                .browser_accelerator_keys(false)
                .disable_drag_drop_handler()
                .devtools(cfg!(debug_assertions))
                .accept_first_mouse(true)
                .on_navigation(|url| {
                    let allowed = is_allowed_app_navigation(url);
                    if !allowed {
                        log::warn!("[webview] Blocked non-app navigation to {url}");
                    }
                    allowed
                })
                .on_new_window(|url, _features| {
                    log::warn!("[webview] Denied in-app new window request: {url}");
                    NewWindowResponse::Deny
                });

            #[cfg(target_os = "macos")]
            {
                win_builder = win_builder
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true);
            }

            let main_win = win_builder.build()?;

            // Why: Windows/macOS 在主窗口创建后才可从原生窗口读取精确系统主题，这里再同步校准一次。
            let resolved_system_theme = detect_initial_system_theme(app.handle());
            {
                let mut guard = app_state
                    .system_theme
                    .lock()
                    .expect("system_theme mutex poisoned");
                *guard = resolved_system_theme;
            }
            let calibrated_effective =
                resolve_effective_theme(&initial_settings.theme, resolved_system_theme);
            configure_platform_webview(
                &main_win,
                calibrated_effective,
                &initial_settings.lighting_preset,
            );
            apply_window_theme(
                app.handle(),
                &initial_settings.theme,
                resolved_system_theme,
            );

            let exit_notify = app_state.exit_notify.clone();
            let restart_notify = app_state.restart_notify.clone();
            let show_window_notify = app_state.show_window_notify.clone();
            let toggle_fullscreen_notify = app_state.toggle_fullscreen_notify.clone();
            let restart_sup = app_state.supervisor.clone();

            let watcher_state = app_state.clone();
            start_system_theme_watcher(
                app.handle(),
                app_state.system_theme.clone(),
                Arc::new(move || watcher_state.settings.get().theme),
            );

            let theme_handle = app.handle().clone();
            let theme_state_for_cmd = app_state.clone();
            tauri::async_runtime::spawn(async move {
                while let Some(pref) = theme_pref_rx.recv().await {
                    let sys = *theme_state_for_cmd
                        .system_theme
                        .lock()
                        .expect("system_theme mutex poisoned");
                    apply_window_theme(&theme_handle, &pref, sys);
                    if let Some(win) = theme_handle.get_webview_window("main") {
                        let lighting = theme_state_for_cmd.settings.get().lighting_preset;
                        apply_webview_background_color(
                            &win,
                            resolve_effective_theme(&pref, sys),
                            &lighting,
                        );
                    }
                }
            });

            app.manage(app_state);
            specta.mount_events(app);

            // 首帧就绪显示主窗口 + 1500ms 兜底超时，确保异常环境下绝不永久隐藏
            let revealed = Arc::new(AtomicBool::new(false));
            let should_maximize = !is_p0_bench && initial_window_state.maximized;
            let show_handle = app.handle().clone();
            let show_revealed = revealed.clone();
            tauri::async_runtime::spawn(async move {
                let _ = tokio::time::timeout(
                    Duration::from_millis(1500),
                    show_window_notify.notified(),
                )
                .await;
                reveal_main_window(&show_handle, &show_revealed, should_maximize);
            });

            let fullscreen_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    toggle_fullscreen_notify.notified().await;
                    if let Some(win) = fullscreen_handle.get_webview_window("main") {
                        let next = !win.is_fullscreen().unwrap_or(false);
                        let _ = win.set_fullscreen(next);
                    }
                }
            });

            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                exit_notify.notified().await;
                app_handle.exit(0);
            });

            let restart_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                restart_notify.notified().await;
                if let Some(state) = restart_handle.try_state::<Arc<AppState>>() {
                    let _ = state.window_state.flush();
                }
                let _ = restart_sup.stop().await;
                match spawn_clean_restart() {
                    Ok(()) => restart_handle.exit(0),
                    Err(err) => log::error!("[gpu] Failed to restart desktop process: {err}"),
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::ThemeChanged(native_theme) => {
                if let Some(state) = window.try_state::<Arc<AppState>>() {
                    let pref = state.settings.get().theme;
                    // Why: Windows/macOS 系统主题切换走原生 WindowEvent::ThemeChanged；
                    // Linux 由 XDG Portal / GIO 监听器负责，仅在用户设为跟随系统且非主动 set_theme 反射时接受原生事件。
                    #[cfg(not(target_os = "linux"))]
                    {
                        handle_system_theme_update(
                            window.app_handle(),
                            &state.system_theme,
                            &pref,
                            SystemTheme::from_tauri_theme(*native_theme),
                        );
                    }
                    #[cfg(target_os = "linux")]
                    let _ = (native_theme, pref);
                }
            }
            WindowEvent::Resized(physical_size) => {
                if std::env::var("BBK_P0_BENCH").ok().as_deref() == Some("1") {
                    return;
                }
                if let Some(state) = window.try_state::<Arc<AppState>>() {
                    let is_fullscreen = window.is_fullscreen().unwrap_or(false);
                    let is_minimized = window.is_minimized().unwrap_or(false);
                    if !is_fullscreen && !is_minimized {
                        let maximized = window.is_maximized().unwrap_or(false);
                        let scale = window.scale_factor().unwrap_or(1.0).max(0.25);
                        let logical = if maximized || physical_size.width == 0 || physical_size.height == 0 {
                            None
                        } else {
                            Some((
                                f64::from(physical_size.width) / scale,
                                f64::from(physical_size.height) / scale,
                            ))
                        };
                        state.window_state.record_geometry(logical, maximized);
                    }
                }
            }
            WindowEvent::Focused(focused) => {
                let _ = window.app_handle().emit("window-focus-changed", *focused);
                if !*focused {
                    if let Some(state) = window.try_state::<Arc<AppState>>() {
                        let _ = state.window_state.flush();
                    }
                }
            }
            WindowEvent::CloseRequested { .. } => {
                if let Some(state) = window.try_state::<Arc<AppState>>() {
                    let _ = state.window_state.flush();
                    let sup = state.supervisor.clone();
                    tauri::async_runtime::block_on(async move {
                        let _ = sup.stop().await;
                    });
                }
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("build Tauri application");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                let _ = state.window_state.flush();
                let sup = state.supervisor.clone();
                tauri::async_runtime::block_on(async move {
                    let _ = sup.stop().await;
                });
            }
        }
    });
}
