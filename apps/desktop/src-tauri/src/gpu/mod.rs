//! 跨平台多显卡枚举、WebView 启动前 GPU 环境变量注入与重启规划模块。
//!
//! // Why: Linux WebKitGTK / EGL 与 Windows WebView2 会在创建窗口上下文时锁死图形驱动，
//! // 因此必须在 `tauri::Builder` 初始化前单线程读取配置并注入环境变量，切卡后通过平滑重启生效。

pub mod detect;
pub mod env_plan;

use std::path::Path;
use std::process::Command;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::storage::read_json_or_default;

pub use detect::{classify_gpu_kind, enumerate_gpu_adapters, parse_lspci_gpu_name};
pub use env_plan::{plan_gpu_env_for_adapter, resolve_webgl_power_preference};

pub const APP_IDENTIFIER: &str = "io.github.rainafterlabs.bbk-cappuccino";
pub const GPU_MANAGED_MARKER_ENV: &str = "BBK_GPU_MANAGED";

/// 由本程序按需清理并接管的跨平台 GPU 驱动选择环境变量
pub const MANAGED_GPU_ENV_KEYS: &[&str] = &[
    "DRI_PRIME",
    "__NV_PRIME_RENDER_OFFLOAD",
    "__NV_PRIME_RENDER_OFFLOAD_PROVIDER",
    "__GLX_VENDOR_LIBRARY_NAME",
    "__EGL_VENDOR_LIBRARY_FILENAMES",
    "VK_ICD_FILENAMES",
    "VK_DRIVER_FILES",
    "MESA_VK_DEVICE_SELECT",
    "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GpuKind {
    Integrated,
    Discrete,
    Virtual,
    Unknown,
}

/// 单个宿主机显示适配器信息 DTO
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GpuAdapterDto {
    pub id: String,
    pub name: String,
    pub vendor: String,
    pub vendor_id: String,
    pub device_id: String,
    pub pci_slot: Option<String>,
    pub driver: Option<String>,
    pub kind: GpuKind,
    pub is_default: bool,
}

/// 前端展示与重启判定所需的完整多显卡状态 DTO
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GpuStatusDto {
    pub adapters: Vec<GpuAdapterDto>,
    pub selected_gpu_id: String,
    pub applied_gpu_id: String,
    pub applied_env: Vec<String>,
    pub needs_restart: bool,
    pub power_preference: String,
    pub multi_gpu_available: bool,
}

/// 进程启动最早期冻结下来的已生效 GPU 状态
#[derive(Debug, Clone)]
pub struct AppliedGpuRuntime {
    pub adapters: Vec<GpuAdapterDto>,
    pub applied_gpu_id: String,
    pub applied_env: Vec<String>,
    pub power_preference: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct EarlyGpuPrefOnly {
    gpu_preference: String,
}

/// 清洗配置中的 `gpuPreference` 字符串（空值与非法值回退为 `"auto"`）
pub fn sanitize_gpu_preference(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("auto") {
        "auto".to_string()
    } else {
        trimmed.to_string()
    }
}

/// 解析与 Tauri `app_data_dir()` 对齐的设置文件路径（供 WebView 初始化前读取）
pub fn resolve_early_settings_path() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "linux")]
    {
        let base = std::env::var_os("XDG_DATA_HOME")
            .filter(|s| !s.is_empty())
            .map(std::path::PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local/share")))?;
        return Some(base.join(APP_IDENTIFIER).join("settings.json"));
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").map(std::path::PathBuf::from)?;
        return Some(
            home.join("Library/Application Support")
                .join(APP_IDENTIFIER)
                .join("settings.json"),
        );
    }
    #[cfg(target_os = "windows")]
    {
        let appdata = std::env::var_os("APPDATA").map(std::path::PathBuf::from)?;
        return Some(appdata.join(APP_IDENTIFIER).join("settings.json"));
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

/// 在任何窗口与 WebView 创建之前读取 `gpuPreference` 并注入对应 GPU 环境变量
pub fn init_gpu_environment_before_webview() -> AppliedGpuRuntime {
    let adapters = enumerate_gpu_adapters();
    let pref = resolve_early_settings_path()
        .map(|p| read_json_or_default::<EarlyGpuPrefOnly>(&p))
        .map(|s| sanitize_gpu_preference(&s.gpu_preference))
        .unwrap_or_else(|| "auto".to_string());

    let managed_restart = std::env::var(GPU_MANAGED_MARKER_ENV).ok().as_deref() == Some("1");
    let matched = if pref == "auto" {
        None
    } else {
        adapters.iter().find(|a| a.id == pref)
    };

    if matched.is_none() && pref != "auto" {
        log::warn!(
            "[gpu] Saved gpuPreference '{pref}' not found among {} detected adapter(s); falling back to auto",
            adapters.len()
        );
    }

    if managed_restart || matched.is_some() {
        for key in MANAGED_GPU_ENV_KEYS {
            std::env::remove_var(key);
        }
    }

    let mut applied_env = Vec::new();
    let (applied_gpu_id, power_preference) = if let Some(adapter) = matched {
        let planned = plan_gpu_env_for_adapter(
            adapter,
            Path::new("/usr/share/glvnd/egl_vendor.d/10_nvidia.json").is_file(),
            Path::new("/usr/share/glvnd/egl_vendor.d/50_mesa.json").is_file(),
            Path::new("/usr/share/vulkan/icd.d/nvidia_icd.json").is_file(),
        );
        for (k, v) in planned {
            std::env::set_var(&k, &v);
            applied_env.push(format!("{k}={v}"));
        }
        (adapter.id.clone(), resolve_webgl_power_preference(Some(adapter)))
    } else {
        let default_adapter = adapters.iter().find(|a| a.is_default).or_else(|| adapters.first());
        let power = if adapters.len() > 1 {
            "default".to_string()
        } else {
            resolve_webgl_power_preference(default_adapter)
        };
        ("auto".to_string(), power)
    };

    AppliedGpuRuntime {
        adapters,
        applied_gpu_id,
        applied_env,
        power_preference,
    }
}

/// 组装重启当前应用的子进程命令，确保清除旧的 GPU 自管环境变量避免残留
pub fn spawn_clean_restart() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("resolve current_exe: {e}"))?;
    let mut cmd = Command::new(&exe);
    let args: Vec<String> = std::env::args().skip(1).collect();
    if !args.is_empty() {
        cmd.args(args);
    }
    for key in MANAGED_GPU_ENV_KEYS {
        cmd.env_remove(key);
    }
    cmd.env(GPU_MANAGED_MARKER_ENV, "1");
    cmd.spawn()
        .map_err(|e| format!("spawn restarted desktop process: {e}"))?;
    Ok(())
}
