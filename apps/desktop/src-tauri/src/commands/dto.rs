//! Tauri IPC 命令数据传输对象（DTO）定义，通过 `specta::Type` 导出 TypeScript 绑定。

use bbk_protocol::HelloAckPayload;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::upstream::SidecarLaunchSpec;

/// 宿主运行时及默认固件启动能力摘要
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfoDto {
    pub app_version: String,
    pub runtime: String,
    pub target_triple: String,
    pub system_theme: String,
    pub system_locale: String,
    pub launch: Option<SidecarLaunchSpec>,
    pub launch_error: Option<String>,
    pub sidecar_running: bool,
    pub auto_bench: bool,
}

/// Sidecar 握手确认载荷 DTO
/// // Why: 刻意保留 snake_case 字段命名，不添加 `rename_all = "camelCase"`，以确保与 `@bbk-cappuccino/protocol` 中的 `HelloAckPayload` 完全对齐。
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct HelloAckDto {
    pub protocol_version: String,
    pub package_version: String,
    pub capabilities: Vec<String>,
}

impl From<HelloAckPayload> for HelloAckDto {
    fn from(ack: HelloAckPayload) -> Self {
        Self {
            protocol_version: ack.protocol_version,
            package_version: ack.package_version,
            capabilities: ack.capabilities,
        }
    }
}

/// 模拟器启动参数 DTO
#[derive(Debug, Clone, Deserialize, Type)]
pub struct BootParamsDto {
    pub firmware_dir: Option<String>,
    pub config_path: Option<String>,
    pub no_config: Option<bool>,
    pub nand_img: Option<String>,
    pub sd_dir: Option<String>,
    pub no_sd: Option<bool>,
    pub virtual_sim: Option<bool>,
    pub enable_net: Option<bool>,
    pub skip_boot_anim: Option<bool>,
    pub slice_size: Option<u32>,
    pub audio_sink: Option<String>,
    pub camera_mode: Option<String>,
}

/// 运行控制指令 DTO（pause / resume / reset / speed）
#[derive(Debug, Clone, Deserialize, Type)]
pub struct RunControlParamsDto {
    pub op: String,
    pub cold: Option<bool>,
    pub speed: Option<f64>,
}

/// 电源及外部传感器环境参数 DTO
#[derive(Debug, Clone, Deserialize, Type)]
pub struct PowerEnvParamsDto {
    pub battery_pct: Option<i32>,
    pub charger: Option<bool>,
    pub headset: Option<bool>,
}

/// SD 卡挂卸载请求 DTO
#[derive(Debug, Clone, Deserialize, Type)]
pub struct SdParamsDto {
    pub op: String,
    pub dir: Option<String>,
}

/// 心跳探测延迟测量结果 DTO
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PingResultDto {
    pub rtt_ms: f64,
    pub ts: Option<f64>,
}

/// P0 实机基准测试结构化报告 DTO
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct P0BenchmarkReportDto {
    pub runtime: String,
    pub viewport: serde_json::Value,
    pub webgl_version: String,
    pub renderer_name: String,
    pub vendor_name: String,
    pub tiers: serde_json::Value,
    pub key_latency_ms: Option<f64>,
    pub webaudio_smoke: serde_json::Value,
    pub camera_smoke: serde_json::Value,
    pub sidecar_smoke: serde_json::Value,
}
