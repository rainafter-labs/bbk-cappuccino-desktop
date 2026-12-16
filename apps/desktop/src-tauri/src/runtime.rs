use std::sync::Arc;

use tauri::{Manager, RunEvent, WindowEvent};

use crate::commands::{specta_builder, AppState};
use crate::gpu::{spawn_clean_restart, AppliedGpuRuntime};
#[cfg(not(target_os = "linux"))]
use crate::theme::{handle_system_theme_update, SystemTheme};
use crate::theme::{
    apply_window_theme, detect_initial_system_theme, start_system_theme_watcher,
};

#[cfg(all(target_os = "linux", feature = "runtime-wry"))]
fn configure_linux_webview<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use webkit2gtk::glib::prelude::*;
    use webkit2gtk::{PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt};

    if let Err(err) = window.with_webview(|platform_webview| {
        let webview = platform_webview.inner();
        if let Some(settings) = WebViewExt::settings(&webview) {
            // Why: Linux WebKitGTK 默认未开启 media-stream，且需显式启用 WebAudio 与免手势播放，
            // 否则 `getUserMedia` 与开机动画/提示音在自动引导阶段可能被策略拦截或静音。
            settings.set_enable_media_stream(true);
            settings.set_enable_webgl(true);
            settings.set_enable_webaudio(true);
            settings.set_media_playback_requires_user_gesture(false);
            log::info!("[linux:wry] Enabled WebKitGTK media-stream, WebGL, WebAudio, and autoplay");
        }
        webview.connect_permission_request(|_wv, req| {
            if req.is::<UserMediaPermissionRequest>() {
                log::info!("[linux:wry] Allowing UserMediaPermissionRequest");
                req.allow();
                return true;
            }
            false
        });
    }) {
        log::warn!("[linux:wry] Failed to configure WebKitGTK webview settings: {err}");
    }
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
            let exit_notify = app_state.exit_notify.clone();
            let restart_notify = app_state.restart_notify.clone();
            let restart_sup = app_state.supervisor.clone();
            let initial_theme_pref = app_state.settings.get().theme;
            apply_window_theme(app.handle(), &initial_theme_pref, initial_system_theme);

            let watcher_state = app_state.clone();
            start_system_theme_watcher(
                app.handle(),
                app_state.system_theme.clone(),
                Arc::new(move || watcher_state.settings.get().theme),
            );

            let theme_handle = app.handle().clone();
            let theme_state_for_cmd = app_state.system_theme.clone();
            tauri::async_runtime::spawn(async move {
                while let Some(pref) = theme_pref_rx.recv().await {
                    let sys = *theme_state_for_cmd
                        .lock()
                        .expect("system_theme mutex poisoned");
                    apply_window_theme(&theme_handle, &pref, sys);
                }
            });

            app.manage(app_state);

            specta.mount_events(app);
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                exit_notify.notified().await;
                app_handle.exit(0);
            });
            let restart_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                restart_notify.notified().await;
                let _ = restart_sup.stop().await;
                match spawn_clean_restart() {
                    Ok(()) => restart_handle.exit(0),
                    Err(err) => log::error!("[gpu] Failed to restart desktop process: {err}"),
                }
            });
            if let Some(win) = app.get_webview_window("main") {
                #[cfg(all(target_os = "linux", feature = "runtime-wry"))]
                configure_linux_webview(&win);

                if std::env::var("BBK_P0_BENCH").ok().as_deref() == Some("1") {
                    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(
                        1920.0, 1080.0,
                    )));
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::ThemeChanged(native_theme) = event {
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
            } else if matches!(event, WindowEvent::CloseRequested { .. }) {
                if let Some(state) = window.try_state::<Arc<AppState>>() {
                    let sup = state.supervisor.clone();
                    tauri::async_runtime::block_on(async move {
                        let _ = sup.stop().await;
                    });
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("build Tauri application");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(state) = app_handle.try_state::<Arc<AppState>>() {
                let sup = state.supervisor.clone();
                tauri::async_runtime::block_on(async move {
                    let _ = sup.stop().await;
                });
            }
        }
    });
}
