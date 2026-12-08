use std::sync::Arc;

use tauri::{Manager, RunEvent, WindowEvent};

use crate::commands::{specta_builder, AppState};
use crate::upstream::UpstreamConfig;

#[cfg(all(target_os = "linux", feature = "runtime-wry"))]
fn configure_linux_webview<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use webkit2gtk::glib::prelude::*;
    use webkit2gtk::{PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt};

    if let Err(err) = window.with_webview(|platform_webview| {
        let webview = platform_webview.inner();
        if let Some(settings) = WebViewExt::settings(&webview) {
            // Why: Linux WebKitGTK 默认未开启 media-stream，且必须接管 permission-request 显式 allow()，
            // 否则 `getUserMedia` 调用会在无交互弹窗时被静默拒绝或挂起。
            settings.set_enable_media_stream(true);
            settings.set_enable_webgl(true);
            log::info!("[linux:wry] Enabled WebKitGTK media-stream and WebGL");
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
pub fn run_app<R: tauri::Runtime>(builder: tauri::Builder<R>) {
    let upstream = UpstreamConfig::load_default().expect("load upstreams.toml configuration");
    let app_state = Arc::new(AppState::new(upstream).expect("initialize AppState"));
    let specta = specta_builder::<R>();

    let state_for_setup = app_state.clone();
    let exit_notify = app_state.exit_notify.clone();
    let app = builder
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .manage(state_for_setup)
        .invoke_handler(specta.invoke_handler())
        .setup(move |app| {
            specta.mount_events(app);
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                exit_notify.notified().await;
                app_handle.exit(0);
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
        .on_window_event({
            let state = app_state.clone();
            move |_window, event| {
                if matches!(event, WindowEvent::CloseRequested { .. }) {
                    let sup = state.supervisor.clone();
                    tauri::async_runtime::block_on(async move {
                        let _ = sup.stop().await;
                    });
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("build Tauri application");

    let state_for_exit = app_state;
    app.run(move |_app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            let sup = state_for_exit.supervisor.clone();
            tauri::async_runtime::block_on(async move {
                let _ = sup.stop().await;
            });
        }
    });
}
