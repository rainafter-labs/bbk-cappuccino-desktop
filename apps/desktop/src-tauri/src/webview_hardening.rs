//! 跨平台 WebView 原生应用加固：禁用网页缩放、浏览器右键菜单、导航手势、外部跳页与冷启动白屏。

use tauri::window::Color;
use tauri::Url;

use crate::theme::SystemTheme;

/// 判定主 WebView 允许加载的 URL，彻底阻止拖拽文件或意外跳转使应用窗口变成网页浏览器。
pub fn is_allowed_app_navigation(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "asset" => true,
        "about" => url.as_str() == "about:blank",
        "http" | "https" => {
            let host = url.host_str().unwrap_or_default();
            if host == "tauri.localhost" {
                return true;
            }
            // Why: 本地开发模式通过 Vite dev server（localhost:1420）加载前端，正式版仅放行 Tauri 内置协议源。
            #[cfg(debug_assertions)]
            if matches!(host, "localhost" | "127.0.0.1") && url.port() == Some(1420) {
                return true;
            }
            false
        }
        _ => false,
    }
}

/// 根据已解析主题与棚拍预设生成与前端 `.viewport-pane` 边缘一致的初始窗口背景色，消除冷启动闪白。
pub fn initial_window_background_color(effective_theme: SystemTheme, lighting_preset: &str) -> Color {
    match (effective_theme, lighting_preset) {
        (SystemTheme::Dark, "warm") => Color(0x14, 0x12, 0x10, 0xFF),
        (SystemTheme::Dark, _) => Color(0x12, 0x14, 0x18, 0xFF),
        (SystemTheme::Light, "warm") => Color(0xCB, 0xC4, 0xBA, 0xFF),
        (SystemTheme::Light, _) => Color(0xC6, 0xCB, 0xD3, 0xFF),
    }
}

/// 按用户偏好与系统主题解析最终生效的明暗主题。
pub fn resolve_effective_theme(preference: &str, system_theme: SystemTheme) -> SystemTheme {
    match preference {
        "dark" => SystemTheme::Dark,
        "light" => SystemTheme::Light,
        _ => system_theme,
    }
}

/// 更新主窗口与底层 WebView 的背景色，避免主题切换后调整窗口尺寸边缘短暂露白。
pub fn apply_webview_background_color<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    effective_theme: SystemTheme,
    lighting_preset: &str,
) {
    let color = initial_window_background_color(effective_theme, lighting_preset);
    if let Err(err) = window.set_background_color(Some(color)) {
        log::debug!("[webview] set_background_color skipped: {err}");
    }

    #[cfg(all(target_os = "linux", feature = "runtime-wry"))]
    {
        use webkit2gtk::WebViewExt;

        let rgba = gtk::gdk::RGBA::new(
            f64::from(color.0) / 255.0,
            f64::from(color.1) / 255.0,
            f64::from(color.2) / 255.0,
            1.0,
        );
        let _ = window.with_webview(move |platform_webview| {
            platform_webview.inner().set_background_color(&rgba);
        });
    }
}

/// 执行平台级 WebView 原生加固（仅在 `runtime-wry` 与对应 OS 边界隔离，维持 `R: tauri::Runtime` 泛型）。
pub fn configure_platform_webview<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    effective_theme: SystemTheme,
    lighting_preset: &str,
) {
    apply_webview_background_color(window, effective_theme, lighting_preset);

    #[cfg(all(target_os = "linux", feature = "runtime-wry"))]
    configure_linux_webkitgtk(window);

    #[cfg(all(target_os = "macos", feature = "runtime-wry"))]
    configure_macos_wkwebview(window);

    #[cfg(all(windows, feature = "runtime-wry"))]
    configure_windows_webview2(window);
}

#[cfg(all(target_os = "linux", feature = "runtime-wry"))]
fn configure_linux_webkitgtk<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use gtk::prelude::WidgetExt;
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
            // Why: 禁用触控板横滑历史导航手势，并仅在开发态保留 WebKit Inspector。
            settings.set_enable_back_forward_navigation_gestures(false);
            settings.set_enable_developer_extras(cfg!(debug_assertions));
            log::info!(
                "[linux:wry] Configured WebKitGTK media/WebGL/native hardening (devtools={})",
                cfg!(debug_assertions)
            );
        }

        // Why: 彻底禁用 WebKitGTK 原生浏览器右键菜单（后退/前进/停止/重新加载/检查元素），消除网页感。
        webview.connect_context_menu(|_wv, _menu, _event, _hit_test| true);

        // Why: 锁死页面级缩放倍率为 1.0，防止快捷键或触控板缩放改动整页布局。
        webview.set_zoom_level(1.0);
        webview.connect_zoom_level_notify(|wv| {
            if (wv.zoom_level() - 1.0).abs() > f64::EPSILON {
                wv.set_zoom_level(1.0);
            }
        });

        // Why: Linux Wayland/X11 下 WebKitGTK 的双指捏合会走 GTK TouchpadPinch 直接缩放视觉视口（Visual Viewport），
        // 该路径绕过 zoom_level 且早于前端事件，必须在 GTK Widget 层直接拦截。
        webview.connect_event(|_wv, event| match event.event_type() {
            gtk::gdk::EventType::TouchpadPinch | gtk::gdk::EventType::TouchpadSwipe => {
                webkit2gtk::glib::Propagation::Stop
            }
            _ => webkit2gtk::glib::Propagation::Proceed,
        });

        // Why: 触摸屏双指捏合发送的是 GDK_TOUCH_* 而非 TouchpadPinch，WebKitGTK 内部经由
        // `wk-view-zoom-gesture`（GtkGestureZoom）直接驱动 Visual Viewport 缩放；必须禁用该手势控制器，
        // 同时保留原始触摸事件传递给前端 PointerEvent，确保 3D 画布双指缩放相机继续正常响应。
        disable_webkitgtk_zoom_gesture(&webview);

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

/// 禁用 WebKitGTK 内部挂载在 `WebKitWebViewBase` 上的原生 `GtkGestureZoom`（`wk-view-zoom-gesture`）。
///
/// Why: 通过 `GType` 校验确认对象合法后，同时停用其 GTK 传播阶段并用 `g_signal_handlers_block_matched`
/// 阻塞关键手势信号（而非销毁信号处理器），既阻止 WebKit 手动转发路径触发整页缩放，又保证析构期断开信号安全无警告。
#[cfg(all(target_os = "linux", feature = "runtime-wry"))]
fn disable_webkitgtk_zoom_gesture(webview: &webkit2gtk::WebView) {
    use gtk::prelude::EventControllerExt;
    use webkit2gtk::glib::gobject_ffi;
    use webkit2gtk::glib::object::ObjectType;
    use webkit2gtk::glib::translate::{from_glib_none, IntoGlib};
    use webkit2gtk::glib::types::StaticType;

    // SAFETY: `webview` 为有效 GObject，`g_object_get_data` 仅借用内部数据指针；
    // 随后通过 `g_type_check_instance_is_a` 校验实例确为 `GtkGestureZoom` 后再操作其传播阶段与信号阻塞。
    unsafe {
        let key = b"wk-view-zoom-gesture\0";
        let raw_ptr = gobject_ffi::g_object_get_data(
            webview.as_ptr() as *mut gobject_ffi::GObject,
            key.as_ptr().cast(),
        );
        if raw_ptr.is_null() {
            log::debug!("[linux:wry] wk-view-zoom-gesture not present on WebKitWebView");
            return;
        }

        let zoom_gtype = gtk::GestureZoom::static_type().into_glib();
        if gobject_ffi::g_type_check_instance_is_a(
            raw_ptr as *mut gobject_ffi::GTypeInstance,
            zoom_gtype,
        ) == 0
        {
            log::warn!("[linux:wry] wk-view-zoom-gesture is not a GtkGestureZoom; skipping");
            return;
        }

        let gesture: gtk::GestureZoom = from_glib_none(raw_ptr as *mut gtk::ffi::GtkGestureZoom);
        gesture.set_propagation_phase(gtk::PropagationPhase::None);

        let mut blocked_total: u32 = 0;
        for signal_name in [
            b"begin\0".as_slice(),
            b"scale-changed\0".as_slice(),
            b"update\0".as_slice(),
            b"end\0".as_slice(),
        ] {
            let signal_id = gobject_ffi::g_signal_lookup(signal_name.as_ptr().cast(), zoom_gtype);
            if signal_id != 0 {
                blocked_total += gobject_ffi::g_signal_handlers_block_matched(
                    raw_ptr as *mut gobject_ffi::GObject,
                    gobject_ffi::G_SIGNAL_MATCH_ID,
                    signal_id,
                    0,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                );
            }
        }

        log::info!(
            "[linux:wry] Disabled WebKitGTK native GtkGestureZoom (blocked {} handlers)",
            blocked_total
        );
    }
}

#[cfg(all(target_os = "macos", feature = "runtime-wry"))]
fn configure_macos_wkwebview<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    use objc2_web_kit::WKWebView;

    if let Err(err) = window.with_webview(|platform_webview| {
        // Why: wry 在 macOS 上未显式关闭 WKWebView 的双指捏合放大（allowsMagnification），
        // 必须直接关闭并锁死 pageZoom 为 1.0，避免触控板双指捏合放大整个应用界面。
        unsafe {
            let wv = &*(platform_webview.inner().cast::<WKWebView>());
            wv.setAllowsMagnification(false);
            wv.setAllowsBackForwardNavigationGestures(false);
            wv.setPageZoom(1.0);
        }
    }) {
        log::warn!("[macos:wry] Failed to configure WKWebView native hardening: {err}");
    }
}

#[cfg(all(windows, feature = "runtime-wry"))]
fn configure_windows_webview2<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) {
    if let Err(err) = window.with_webview(|platform_webview| {
        // Why: wry 在 Windows 上默认保留 WebView2 右键菜单与内置错误页，需显式关闭以保持原生桌面体验。
        unsafe {
            if let Ok(core) = platform_webview.controller().CoreWebView2() {
                if let Ok(settings) = core.Settings() {
                    let _ = settings.SetAreDefaultContextMenusEnabled(false);
                    let _ = settings.SetIsBuiltInErrorPageEnabled(false);
                    let _ = settings.SetIsStatusBarEnabled(false);
                    let _ = settings.SetIsZoomControlEnabled(false);
                    let _ = settings.SetAreDevToolsEnabled(cfg!(debug_assertions));
                }
            }
        }
    }) {
        log::warn!("[windows:wry] Failed to configure WebView2 native hardening: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_allowed_app_navigation_urls() {
        assert!(is_allowed_app_navigation(
            &Url::parse("tauri://localhost/index.html").unwrap()
        ));
        assert!(is_allowed_app_navigation(
            &Url::parse("https://tauri.localhost/").unwrap()
        ));
        assert!(is_allowed_app_navigation(
            &Url::parse("http://tauri.localhost/").unwrap()
        ));
        assert!(is_allowed_app_navigation(
            &Url::parse("asset://localhost/i518.glb").unwrap()
        ));
        assert!(is_allowed_app_navigation(&Url::parse("about:blank").unwrap()));

        assert!(!is_allowed_app_navigation(
            &Url::parse("https://github.com/rainafter-labs/bbk-cappuccino-desktop").unwrap()
        ));
        assert!(!is_allowed_app_navigation(
            &Url::parse("file:///etc/passwd").unwrap()
        ));
        assert!(!is_allowed_app_navigation(
            &Url::parse("javascript:alert(1)").unwrap()
        ));
    }

    #[test]
    fn picks_matching_background_color_for_theme_and_lighting() {
        assert_eq!(
            initial_window_background_color(SystemTheme::Dark, "studio"),
            Color(0x12, 0x14, 0x18, 0xFF)
        );
        assert_eq!(
            initial_window_background_color(SystemTheme::Dark, "warm"),
            Color(0x14, 0x12, 0x10, 0xFF)
        );
        assert_eq!(
            initial_window_background_color(SystemTheme::Light, "studio"),
            Color(0xC6, 0xCB, 0xD3, 0xFF)
        );
        assert_eq!(
            initial_window_background_color(SystemTheme::Light, "warm"),
            Color(0xCB, 0xC4, 0xBA, 0xFF)
        );
    }

    #[test]
    fn default_capability_allows_window_dragging_for_overlay_titlebar() {
        // Why: macOS Overlay 沉浸式标题栏通过 `data-tauri-drag-region` 调用 `start_dragging`，
        // 而 `core:default`（含 `core:window:default`）不包含该权限，必须显式授予否则顶部拖拽区失效。
        let raw = include_str!("../capabilities/default.json");
        let capability: serde_json::Value =
            serde_json::from_str(raw).expect("capabilities/default.json must be valid JSON");
        let windows = capability["windows"]
            .as_array()
            .expect("windows must be an array");
        assert!(
            windows.iter().any(|w| w.as_str() == Some("main")),
            "default capability must apply to the main window"
        );
        let permissions = capability["permissions"]
            .as_array()
            .expect("permissions must be an array");
        assert!(
            permissions
                .iter()
                .any(|p| p.as_str() == Some("core:window:allow-start-dragging")),
            "default capability must grant core:window:allow-start-dragging for data-tauri-drag-region"
        );
    }
}
