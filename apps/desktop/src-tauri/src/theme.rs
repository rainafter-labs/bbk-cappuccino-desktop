//! 跨平台系统主题探测与实时监听（覆盖 Windows、macOS 与 Linux X11/Wayland）。
//!
//! - Linux：优先通过 XDG Desktop Portal D-Bus (`org.freedesktop.appearance` / `color-scheme`)
//!   实现 X11 与 Wayland 通用冷启动探测与 `SettingChanged` 信号热切换监听，并辅以 GIO `gsettings`、
//!   `GTK_THEME`、`gtk-3.0/settings.ini` 与 KDE `kdeglobals` 回退链。
//! - Windows / macOS：读取并监听 Tauri 原生窗口主题事件（`window.theme()` / `WindowEvent::ThemeChanged`）。

use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter, Manager};

/// 已解析的系统明暗主题
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemTheme {
    Light,
    Dark,
}

impl SystemTheme {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }

    pub const fn to_tauri_theme(self) -> tauri::Theme {
        match self {
            Self::Light => tauri::Theme::Light,
            Self::Dark => tauri::Theme::Dark,
        }
    }

    pub fn from_tauri_theme(theme: tauri::Theme) -> Self {
        match theme {
            tauri::Theme::Dark => Self::Dark,
            tauri::Theme::Light => Self::Light,
            _ => Self::Light,
        }
    }
}

/// 将用户主题偏好与当前系统主题同步应用至主窗口原生装饰栏。
pub fn apply_window_theme<R: tauri::Runtime>(
    app: &AppHandle<R>,
    preference: &str,
    system_theme: SystemTheme,
) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let target = match preference {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => {
            // Why: Linux 下 Wry/GTK 在 KDE/Hyprland/Wayland 等环境中不总是自动跟随 XDG Portal，
            // 在「跟随系统」模式下显式同步已探测到的系统主题，可确保窗口标题栏与 WebView 媒体查询一致。
            #[cfg(target_os = "linux")]
            {
                Some(system_theme.to_tauri_theme())
            }
            #[cfg(not(target_os = "linux"))]
            {
                let _ = system_theme;
                None
            }
        }
    };
    if let Err(err) = win.set_theme(target) {
        log::debug!("[theme] set_theme({target:?}) skipped: {err}");
    }
}

/// 探测当前平台的初始系统主题（用于冷启动）。
pub fn detect_initial_system_theme<R: tauri::Runtime>(app: &AppHandle<R>) -> SystemTheme {
    #[cfg(target_os = "linux")]
    {
        if let Some(detected) = linux::detect_system_theme() {
            return detected;
        }
    }

    if let Some(win) = app.get_webview_window("main") {
        if let Ok(native) = win.theme() {
            return SystemTheme::from_tauri_theme(native);
        }
    }

    SystemTheme::Light
}

/// 注册平台级系统主题热切换监听，并在变化时更新缓存、窗口主题与前端事件。
pub fn start_system_theme_watcher<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state_theme: Arc<Mutex<SystemTheme>>,
    get_preference: Arc<dyn Fn() -> String + Send + Sync>,
) {
    #[cfg(all(target_os = "linux", feature = "runtime-wry"))]
    {
        linux::spawn_watchers(app.clone(), state_theme, get_preference);
    }
    #[cfg(not(all(target_os = "linux", feature = "runtime-wry")))]
    {
        let _ = (app, state_theme, get_preference);
    }
}

/// 统一处理系统主题变更（去重、同步窗口原生主题并广播给前端）。
pub fn handle_system_theme_update<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state_theme: &Arc<Mutex<SystemTheme>>,
    preference: &str,
    next: SystemTheme,
) {
    let changed = {
        let mut guard = state_theme.lock().expect("system_theme mutex poisoned");
        if *guard == next {
            false
        } else {
            *guard = next;
            true
        }
    };
    if !changed {
        return;
    }
    if preference == "system" {
        apply_window_theme(app, preference, next);
    }
    let _ = app.emit("system-theme-changed", next.as_str());
    log::info!("[theme] System theme changed -> {}", next.as_str());
}

/// 解析 XDG Desktop Portal `org.freedesktop.appearance` `color-scheme` 规范数值（1=Dark, 2=Light, 0=未指定）。
pub fn parse_portal_color_scheme_code(code: u32) -> Option<SystemTheme> {
    match code {
        1 => Some(SystemTheme::Dark),
        2 => Some(SystemTheme::Light),
        _ => None,
    }
}

/// 根据常见 GTK / GNOME / KDE 主题名称判断是否偏深色。
pub fn parse_theme_name_hint(name: &str) -> Option<SystemTheme> {
    let lower = name.trim().trim_matches(['\'', '"']).to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower == "prefer-dark" || lower.contains("dark") || lower.contains("noir") {
        return Some(SystemTheme::Dark);
    }
    if lower == "prefer-light" || lower.contains("light") {
        return Some(SystemTheme::Light);
    }
    None
}

/// 解析 `gtk-3.0/settings.ini` 文本内容以判定深浅色倾向。
pub fn parse_gtk_settings_ini(content: &str) -> Option<SystemTheme> {
    let mut theme_hint = None;
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with('[') {
            continue;
        }
        let Some((key, val)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        let val = val.trim();
        if key == "gtk-application-prefer-dark-theme" {
            let v = val.to_ascii_lowercase();
            if v == "1" || v == "true" {
                return Some(SystemTheme::Dark);
            }
            if v == "0" || v == "false" {
                theme_hint = Some(SystemTheme::Light);
            }
        } else if key == "gtk-theme-name" {
            if let Some(parsed) = parse_theme_name_hint(val) {
                theme_hint = Some(parsed);
            }
        }
    }
    theme_hint
}

/// 解析 KDE `kdeglobals` 文本内容（优先检查 `[Colors:Window] BackgroundNormal` 亮度，其次检查 `ColorScheme` 名称）。
pub fn parse_kdeglobals(content: &str) -> Option<SystemTheme> {
    let mut section = String::new();
    let mut scheme_hint = None;
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            section = line[1..line.len() - 1].trim().to_string();
            continue;
        }
        let Some((key, val)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        let val = val.trim();
        if section == "Colors:Window" && key == "BackgroundNormal" {
            let parts: Vec<f64> = val
                .split(',')
                .filter_map(|s| s.trim().parse::<f64>().ok())
                .collect();
            if parts.len() >= 3 {
                let luma = 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
                return Some(if luma < 128.0 {
                    SystemTheme::Dark
                } else {
                    SystemTheme::Light
                });
            }
        } else if section == "General" && key == "ColorScheme" {
            scheme_hint = parse_theme_name_hint(val);
        }
    }
    scheme_hint
}

/// 从给定配置目录（`XDG_CONFIG_HOME` 或 `~/.config`）依次读取 GTK 与 KDE 静态配置文件兜底判定。
pub fn detect_theme_from_config_files(config_dir: &Path) -> Option<SystemTheme> {
    if let Ok(ini) = std::fs::read_to_string(config_dir.join("gtk-3.0/settings.ini")) {
        if let Some(theme) = parse_gtk_settings_ini(&ini) {
            return Some(theme);
        }
    }
    if let Ok(kde) = std::fs::read_to_string(config_dir.join("kdeglobals")) {
        if let Some(theme) = parse_kdeglobals(&kde) {
            return Some(theme);
        }
    }
    None
}

#[cfg(target_os = "linux")]
mod linux {
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};

    use tauri::AppHandle;

    use super::{
        detect_theme_from_config_files, handle_system_theme_update,
        parse_portal_color_scheme_code, parse_theme_name_hint, SystemTheme,
    };

    const PORTAL_BUS: &str = "org.freedesktop.portal.Desktop";
    const PORTAL_PATH: &str = "/org/freedesktop/portal/desktop";
    const PORTAL_SETTINGS_IFACE: &str = "org.freedesktop.portal.Settings";
    const APPEARANCE_NS: &str = "org.freedesktop.appearance";
    const COLOR_SCHEME_KEY: &str = "color-scheme";

    fn xdg_config_dir() -> Option<PathBuf> {
        std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
    }

    #[cfg(feature = "runtime-wry")]
    fn unwrap_variant_u32(variant: &webkit2gtk::glib::Variant) -> Option<u32> {
        use webkit2gtk::glib::VariantTy;

        if variant.is_type(VariantTy::UINT32) {
            return variant.get::<u32>();
        }
        if variant.is_type(VariantTy::VARIANT) {
            if let Some(inner) = variant.get::<webkit2gtk::glib::Variant>() {
                return unwrap_variant_u32(&inner);
            }
        }
        if variant.is_container() && variant.n_children() > 0 {
            let child = variant.child_value(0);
            return unwrap_variant_u32(&child);
        }
        None
    }

    #[cfg(feature = "runtime-wry")]
    fn detect_via_portal_dbus() -> Option<SystemTheme> {
        use webkit2gtk::gio::{self, DBusCallFlags};
        use webkit2gtk::glib::Variant;

        let conn = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
        let params = Variant::tuple_from_iter([
            Variant::from(APPEARANCE_NS),
            Variant::from(COLOR_SCHEME_KEY),
        ]);

        // 优先尝试 Portal Settings v2 `ReadOne`，不支持时平滑回退到 v1 `Read`
        for method in ["ReadOne", "Read"] {
            if let Ok(reply) = conn.call_sync(
                Some(PORTAL_BUS),
                PORTAL_PATH,
                PORTAL_SETTINGS_IFACE,
                method,
                Some(&params),
                None,
                DBusCallFlags::NONE,
                1500,
                gio::Cancellable::NONE,
            ) {
                if let Some(code) = unwrap_variant_u32(&reply) {
                    if let Some(theme) = parse_portal_color_scheme_code(code) {
                        return Some(theme);
                    }
                }
            }
        }
        None
    }

    #[cfg(feature = "runtime-wry")]
    fn detect_via_gio_settings() -> Option<SystemTheme> {
        use webkit2gtk::gio::{self, prelude::SettingsExt};

        let source = gio::SettingsSchemaSource::default()?;
        let schema = source.lookup("org.gnome.desktop.interface", true)?;
        let settings = gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None);

        if schema.has_key("color-scheme") {
            let scheme = settings.string("color-scheme");
            if let Some(theme) = parse_theme_name_hint(scheme.as_str()) {
                return Some(theme);
            }
        }
        if schema.has_key("gtk-theme") {
            let gtk_theme = settings.string("gtk-theme");
            if let Some(theme) = parse_theme_name_hint(gtk_theme.as_str()) {
                return Some(theme);
            }
        }
        None
    }

    pub fn detect_system_theme() -> Option<SystemTheme> {
        // 1. 优先读取 XDG Desktop Portal（Wayland 与 X11 下 GNOME/KDE/Hyprland/XFCE 统一标准）
        #[cfg(feature = "runtime-wry")]
        if let Some(theme) = detect_via_portal_dbus() {
            return Some(theme);
        }

        // 2. 回退读取 GNOME/GTK GIO Settings
        #[cfg(feature = "runtime-wry")]
        if let Some(theme) = detect_via_gio_settings() {
            return Some(theme);
        }

        // 3. 回退检查 GTK_THEME 环境变量（常用于纯 X11 / 自定义启动脚本测试）
        if let Ok(gtk_env) = std::env::var("GTK_THEME") {
            if let Some(theme) = parse_theme_name_hint(&gtk_env) {
                return Some(theme);
            }
        }

        // 4. 回退检查 ~/.config/gtk-3.0/settings.ini 与 ~/.config/kdeglobals
        if let Some(cfg_dir) = xdg_config_dir() {
            if let Some(theme) = detect_theme_from_config_files(&cfg_dir) {
                return Some(theme);
            }
        }

        None
    }

    #[cfg(feature = "runtime-wry")]
    pub fn spawn_watchers<R: tauri::Runtime>(
        app: AppHandle<R>,
        state_theme: Arc<Mutex<SystemTheme>>,
        get_preference: Arc<dyn Fn() -> String + Send + Sync>,
    ) {
        use webkit2gtk::gio::{self, prelude::SettingsExt, DBusSignalFlags};

        // 通道 A：订阅 XDG Desktop Portal D-Bus `SettingChanged`（X11 & Wayland 实时热切换主通道）
        if let Ok(conn) = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE) {
            let app_portal = app.clone();
            let state_portal = state_theme.clone();
            let pref_portal = get_preference.clone();
            let sub = conn.subscribe_to_signal(
                Some(PORTAL_BUS),
                Some(PORTAL_SETTINGS_IFACE),
                Some("SettingChanged"),
                Some(PORTAL_PATH),
                Some(APPEARANCE_NS),
                DBusSignalFlags::NONE,
                move |signal| {
                    let params = signal.parameters;
                    // 信号签名：(s namespace, s key, v value)
                    if params.n_children() < 3 {
                        return;
                    }
                    let ns = params.child_value(0).get::<String>().unwrap_or_default();
                    let key = params.child_value(1).get::<String>().unwrap_or_default();
                    if ns != APPEARANCE_NS || key != COLOR_SCHEME_KEY {
                        return;
                    }
                    let val_variant = params.child_value(2);
                    let next = unwrap_variant_u32(&val_variant)
                        .and_then(parse_portal_color_scheme_code)
                        .or_else(detect_system_theme)
                        .unwrap_or(SystemTheme::Light);
                    let pref = pref_portal();
                    handle_system_theme_update(&app_portal, &state_portal, &pref, next);
                },
            );
            // Why: 将 D-Bus 连接与订阅句柄泄漏至进程生命周期，确保信号监听在应用运行全程持续有效。
            std::mem::forget(sub);
            std::mem::forget(conn);
            log::info!("[theme:linux] Subscribed to XDG Desktop Portal appearance SettingChanged");
        }

        // 通道 B：同步订阅 GIO `org.gnome.desktop.interface` 信号（兼容无 Portal 的 X11/GTK 环境热切换）
        if let Some(source) = gio::SettingsSchemaSource::default() {
            if let Some(schema) = source.lookup("org.gnome.desktop.interface", true) {
                let has_color_scheme = schema.has_key("color-scheme");
                let has_gtk_theme = schema.has_key("gtk-theme");
                if has_color_scheme || has_gtk_theme {
                    let settings =
                        gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None);
                    let notify = move |s: &gio::Settings| {
                        let from_scheme = if has_color_scheme {
                            parse_theme_name_hint(s.string("color-scheme").as_str())
                        } else {
                            None
                        };
                        let from_gtk = if from_scheme.is_none() && has_gtk_theme {
                            parse_theme_name_hint(s.string("gtk-theme").as_str())
                        } else {
                            None
                        };
                        let next = from_scheme
                            .or(from_gtk)
                            .or_else(detect_system_theme)
                            .unwrap_or(SystemTheme::Light);
                        let pref = get_preference();
                        handle_system_theme_update(&app, &state_theme, &pref, next);
                    };
                    settings.connect_changed(None, move |s, key| {
                        if key == "color-scheme" || key == "gtk-theme" {
                            notify(s);
                        }
                    });
                    std::mem::forget(settings);
                    log::info!(
                        "[theme:linux] Subscribed to GIO org.gnome.desktop.interface theme changes"
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_portal_codes_and_theme_names() {
        assert_eq!(parse_portal_color_scheme_code(1), Some(SystemTheme::Dark));
        assert_eq!(parse_portal_color_scheme_code(2), Some(SystemTheme::Light));
        assert_eq!(parse_portal_color_scheme_code(0), None);

        assert_eq!(parse_theme_name_hint("'prefer-dark'"), Some(SystemTheme::Dark));
        assert_eq!(parse_theme_name_hint("'prefer-light'"), Some(SystemTheme::Light));
        assert_eq!(parse_theme_name_hint("Adwaita:dark"), Some(SystemTheme::Dark));
        assert_eq!(parse_theme_name_hint("Breeze-Dark"), Some(SystemTheme::Dark));
        assert_eq!(parse_theme_name_hint("BreezeLight"), Some(SystemTheme::Light));
        assert_eq!(parse_theme_name_hint("default"), None);
    }

    #[test]
    fn parses_gtk_ini_and_kdeglobals_files() {
        assert_eq!(
            parse_gtk_settings_ini("[Settings]\ngtk-application-prefer-dark-theme=1\n"),
            Some(SystemTheme::Dark)
        );
        assert_eq!(
            parse_gtk_settings_ini("[Settings]\ngtk-theme-name=Adwaita-dark\n"),
            Some(SystemTheme::Dark)
        );
        assert_eq!(
            parse_gtk_settings_ini("[Settings]\ngtk-application-prefer-dark-theme=false\n"),
            Some(SystemTheme::Light)
        );

        assert_eq!(
            parse_kdeglobals("[Colors:Window]\nBackgroundNormal=35,38,41\n"),
            Some(SystemTheme::Dark)
        );
        assert_eq!(
            parse_kdeglobals("[Colors:Window]\nBackgroundNormal=239,240,241\n"),
            Some(SystemTheme::Light)
        );
        assert_eq!(
            parse_kdeglobals("[General]\nColorScheme=BreezeDark\n"),
            Some(SystemTheme::Dark)
        );
    }
}
