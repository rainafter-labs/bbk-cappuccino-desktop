//! Tauri IPC 命令路由、全局应用状态与 TypeScript 绑定生成器。

pub mod cache_paths;
pub mod dto;
pub mod firmware;
pub mod gpu;
pub mod settings;
pub mod sidecar;

pub use dto::*;

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};

use tauri::State;
use tokio::sync::mpsc;

use crate::bridge::BridgeHub;
use crate::firmware::FirmwareProber;
use crate::gpu::AppliedGpuRuntime;
use crate::process::hide_console_window_std;
use crate::settings::SettingsStore;
use crate::sidecar::SidecarSupervisor;
use crate::theme::SystemTheme;
use crate::upstream::{LaunchSource, UpstreamConfig};
use crate::window_state::WindowStateStore;

const ALLOWED_EXTERNAL_URL_PREFIXES: &[&str] = &["https://github.com/rainafter-labs/"];

/// 从标准语言环境变量中提取有效区域标签（过滤 `C` / `POSIX`，兼容 `zh_CN.UTF-8` 与 `LANGUAGE=zh_CN:en_US`）。
fn pick_system_locale_tag(candidates: &[Option<String>]) -> String {
    for raw in candidates.iter().flatten() {
        for part in raw.split(':') {
            let trimmed = part.trim();
            if trimmed.is_empty() {
                continue;
            }
            let base = trimmed
                .split('.')
                .next()
                .unwrap_or(trimmed)
                .split('@')
                .next()
                .unwrap_or(trimmed)
                .trim();
            let lower = base.to_ascii_lowercase();
            if lower.is_empty() || lower == "c" || lower == "posix" {
                continue;
            }
            return base.replace('_', "-");
        }
    }
    String::new()
}

fn detect_system_locale() -> String {
    pick_system_locale_tag(&[
        std::env::var("LC_ALL").ok(),
        std::env::var("LC_MESSAGES").ok(),
        std::env::var("LANG").ok(),
        std::env::var("LANGUAGE").ok(),
    ])
}

fn validate_external_url(raw: &str) -> Result<&str, String> {
    let url = raw.trim();
    if url.is_empty() || url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("外部链接格式无效".to_string());
    }
    if !ALLOWED_EXTERNAL_URL_PREFIXES
        .iter()
        .any(|prefix| url.starts_with(prefix))
    {
        return Err(format!("拒绝打开未授权的外部链接: {url}"));
    }
    Ok(url)
}

/// 跨命令与运行时生命周期共享的全局应用状态
pub struct AppState {
    pub data_dir: PathBuf,
    pub supervisor: SidecarSupervisor,
    pub bridge: BridgeHub,
    pub settings: SettingsStore,
    pub window_state: WindowStateStore,
    pub firmware_prober: FirmwareProber,
    pub applied_gpu: AppliedGpuRuntime,
    pub system_theme: Arc<Mutex<SystemTheme>>,
    pub theme_pref_tx: mpsc::UnboundedSender<String>,
    // Why: 通过 Notify 解耦自动基准测试退出、显卡切换重启、首帧显示与全屏切换信号，避免在泛型 `specta_builder<R>` 内定义泛型命令触发 Rust E0401。
    pub exit_notify: Arc<tokio::sync::Notify>,
    pub restart_notify: Arc<tokio::sync::Notify>,
    pub show_window_notify: Arc<tokio::sync::Notify>,
    pub toggle_fullscreen_notify: Arc<tokio::sync::Notify>,
}

impl AppState {
    pub fn new(
        data_dir: PathBuf,
        applied_gpu: AppliedGpuRuntime,
        initial_system_theme: SystemTheme,
    ) -> (Self, mpsc::UnboundedReceiver<String>) {
        let sidecar_data_dir = data_dir.clone();
        let spec = LaunchSource::resolver(move || {
            UpstreamConfig::for_runtime()?.launch_spec_with_data_dir(Some(&sidecar_data_dir))
        });
        let tool_data_dir = data_dir.clone();
        let tool_spec = LaunchSource::resolver(move || {
            UpstreamConfig::for_runtime()?.tool_launch_spec_with_data_dir(Some(&tool_data_dir))
        });
        let bridge = BridgeHub::new();
        let supervisor = SidecarSupervisor::new(spec, bridge.clone());
        let settings = SettingsStore::new(data_dir.clone());
        let window_state = WindowStateStore::new(data_dir.clone());
        let firmware_prober = FirmwareProber::new(tool_spec);
        let (theme_pref_tx, theme_pref_rx) = mpsc::unbounded_channel();
        let state = Self {
            data_dir,
            supervisor,
            bridge,
            settings,
            window_state,
            firmware_prober,
            applied_gpu,
            system_theme: Arc::new(Mutex::new(initial_system_theme)),
            theme_pref_tx,
            exit_notify: Arc::new(tokio::sync::Notify::new()),
            restart_notify: Arc::new(tokio::sync::Notify::new()),
            show_window_notify: Arc::new(tokio::sync::Notify::new()),
            toggle_fullscreen_notify: Arc::new(tokio::sync::Notify::new()),
        };
        (state, theme_pref_rx)
    }
}

#[tauri::command]
#[specta::specta]
pub async fn get_runtime_info(state: State<'_, Arc<AppState>>) -> Result<RuntimeInfoDto, String> {
    let running = state.supervisor.is_running().await;
    let runtime = if cfg!(feature = "runtime-wry") {
        "wry".to_string()
    } else {
        "cef".to_string()
    };
    let auto_bench = std::env::var("BBK_P0_BENCH").ok().as_deref() == Some("1");
    let launch = state.supervisor.launch_spec();
    let system_theme = state
        .system_theme
        .lock()
        .expect("system_theme mutex poisoned")
        .as_str()
        .to_string();
    Ok(RuntimeInfoDto {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        runtime,
        target_triple: crate::upstream::current_target_triple().to_string(),
        system_theme,
        system_locale: detect_system_locale(),
        launch_error: launch.as_ref().err().map(ToString::to_string),
        launch: launch.ok(),
        sidecar_running: running,
        auto_bench,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn get_system_theme(state: State<'_, Arc<AppState>>) -> Result<String, String> {
    Ok(state
        .system_theme
        .lock()
        .expect("system_theme mutex poisoned")
        .as_str()
        .to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn set_window_theme(state: State<'_, Arc<AppState>>, theme: String) -> Result<(), String> {
    let clean = match theme.as_str() {
        "light" | "dark" | "system" => theme,
        _ => "system".to_string(),
    };
    let _ = state.theme_pref_tx.send(clean);
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn report_p0_benchmark(
    state: State<'_, Arc<AppState>>,
    report: P0BenchmarkReportDto,
) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
    println!("=== P0_BENCHMARK_JSON_BEGIN ===\n{json}\n=== P0_BENCHMARK_JSON_END ===");
    if let Ok(out_path) = std::env::var("BBK_P0_BENCH_OUT") {
        let _ = std::fs::write(&out_path, &json);
    }
    if std::env::var("BBK_P0_BENCH_EXIT").ok().as_deref() == Some("1") {
        state.exit_notify.notify_one();
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn show_main_window(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.show_window_notify.notify_one();
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn toggle_fullscreen(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.toggle_fullscreen_notify.notify_one();
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn app_quit(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.exit_notify.notify_one();
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let valid_url = validate_external_url(&url)?.to_string();
    // Why: 通过白名单限制与系统原生 URL 打开器跳转开源仓库，避免引入额外第三方 opener 依赖并兼容三平台。
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(&valid_url);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &valid_url]);
        hide_console_window_std(&mut c);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(&valid_url);
        let _ = hide_console_window_std(&mut c);
        c
    };

    cmd.spawn()
        .map_err(|err| format!("无法调用系统浏览器打开链接: {err}"))?;
    Ok(())
}

/// 组装支持任意 `R: tauri::Runtime` 的 `tauri-specta` 命令构建器
pub fn specta_builder<R: tauri::Runtime>() -> tauri_specta::Builder<R> {
    tauri_specta::Builder::<R>::new()
        .dangerously_cast_bigints_to_number()
        .commands(tauri_specta::collect_commands![
            get_runtime_info,
            get_system_theme,
            set_window_theme,
            show_main_window,
            toggle_fullscreen,
            app_quit,
            open_external_url,
            gpu::gpu_get_status,
            gpu::app_restart,
            settings::settings_get,
            settings::settings_update,
            firmware::firmware_probe,
            sidecar::sidecar_start,
            sidecar::sidecar_boot,
            sidecar::sidecar_stop,
            sidecar::sidecar_restart,
            sidecar::sidecar_send_key,
            sidecar::sidecar_release_all_keys,
            sidecar::sidecar_run_control,
            sidecar::sidecar_set_power_env,
            sidecar::sidecar_sd,
            sidecar::sidecar_request_screenshot,
            sidecar::sidecar_send_camera_frame,
            sidecar::sidecar_reply_audio_has,
            sidecar::sidecar_ping,
            sidecar::subscribe_frames,
            sidecar::subscribe_events,
            sidecar::subscribe_audio,
            sidecar::save_screenshot_file,
            report_p0_benchmark,
        ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use specta_typescript::Typescript;

    #[test]
    fn export_specta_bindings() {
        let out_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/bindings.ts");
        // Why: `tauri::ipc::Response` 在 specta-typescript 中映射为未声明的 `TAURI_RESPONSE`，必须手动补充别名以通过类型检查。
        let ts = Typescript::default().with_raw("export type TAURI_RESPONSE = ArrayBuffer;");
        specta_builder::<tauri::Wry>()
            .export(ts, &out_path)
            .expect("export TypeScript bindings via tauri-specta");
    }

    #[test]
    fn validate_external_url_enforces_whitelist() {
        assert_eq!(
            validate_external_url("https://github.com/rainafter-labs/bbk-cappuccino-desktop"),
            Ok("https://github.com/rainafter-labs/bbk-cappuccino-desktop")
        );
        assert!(validate_external_url("http://github.com/rainafter-labs/bbk-cappuccino-desktop").is_err());
        assert!(validate_external_url("https://example.com/repo").is_err());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("https://github.com/rainafter-labs/a\nrm").is_err());
    }

    #[test]
    fn picks_system_locale_tag_with_posix_precedence() {
        assert_eq!(
            pick_system_locale_tag(&[
                Some("C.UTF-8".to_string()),
                None,
                Some("zh_CN.UTF-8".to_string()),
                Some("en_US".to_string()),
            ]),
            "zh-CN"
        );
        assert_eq!(
            pick_system_locale_tag(&[Some("en_US.UTF-8".to_string())]),
            "en-US"
        );
        assert_eq!(
            pick_system_locale_tag(&[None, None, None, Some("ja_JP:en_US".to_string())]),
            "ja-JP"
        );
        assert_eq!(pick_system_locale_tag(&[Some("POSIX".to_string())]), "");
    }
}
