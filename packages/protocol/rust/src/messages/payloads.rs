//! 控制面与二进制协议负载结构体定义（与 docs/protocol/README.md v1.0 契约严格对齐）。

use bytes::Bytes;
use serde::{Deserialize, Serialize};

/// 空负载控制消息（用于 `KEY_RELEASE_ALL`、`SHUTDOWN`）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EmptyPayload {}

/// 宿主握手请求负载（`HELLO`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HelloPayload {
    pub min_version: String,
    pub max_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capabilities: Option<Vec<String>>,
}

/// 模拟器启动参数负载（`BOOT`）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct BootPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub firmware_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub no_config: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nand_img: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub factory_archive: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub factory_config_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sd_img: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sd_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sd_pack: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub no_sd: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub virtual_sim: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enable_net: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub https_proxy: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_boot_anim: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trace_mmio: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slice_size: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_sink: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera_device: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub soundfont: Option<String>,
}

/// 键盘按键按下/抬起事件负载（`KEY`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyPayload {
    pub code: String,
    pub down: bool,
}

/// 运行控制命令负载（`RUN_CONTROL`：pause/resume/reset/speed）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RunControlPayload {
    pub op: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cold: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
}

/// SD 卡插拔与目录/镜像切换负载（`SD`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SdPayload {
    pub op: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
}

/// 供电与外设状态负载（`POWER_ENV`）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PowerEnvPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub battery_pct: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub charger: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub headset: Option<bool>,
}

/// 截图请求负载（`SCREENSHOT`）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScreenshotReqPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
}

/// 前端音频缓存命中查询响应（`AUDIO_HAS_REPLY`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioHasReplyPayload {
    pub id: String,
    pub has: bool,
}

/// 心跳探测请求负载（`PING`）。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PingPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ts: Option<f64>,
}

/// Sidecar 握手响应负载（`HELLO_ACK`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HelloAckPayload {
    pub protocol_version: String,
    pub package_version: String,
    pub capabilities: Vec<String>,
}

/// Sidecar 就绪通知负载（`READY`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReadyPayload {
    pub firmware_dir: String,
    pub symbols_count: u64,
    pub width: u32,
    pub height: u32,
    pub sd_mounted: bool,
    pub audio_sink: String,
    pub camera_mode: String,
}

/// 模拟器周期运行指标（`STATS`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StatsPayload {
    pub speed: f64,
    pub fps: f64,
    pub tdma_ticks: u64,
    pub total_steps: u64,
    pub frame_count: u64,
    pub paused: bool,
}

/// Sidecar 日志转发负载（`LOG`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogPayload {
    pub level: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag: Option<String>,
    pub message: String,
}

/// 可恢复错误通知负载（`ERROR`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ErrorPayload {
    pub code: String,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ref_seq: Option<u32>,
    pub fatal: bool,
}

/// 致命错误通知负载（`FATAL`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FatalPayload {
    pub code: String,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/// 启动里程碑事件负载（`MILESTONE`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MilestonePayload {
    pub name: String,
    pub addr: u64,
}

/// 摄像头采样开关请求（`CAMERA_REQUEST`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CameraRequestPayload {
    pub active: bool,
    pub w: u32,
    pub h: u32,
}

/// 存储挂载状态变化通知（`STORAGE`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoragePayload {
    pub sd_mounted: bool,
    #[serde(default)]
    pub sd_image: Option<String>,
    #[serde(default)]
    pub pending_sd_image: Option<String>,
    #[serde(default)]
    pub sd_dir: Option<String>,
    #[serde(default)]
    pub pending_sd_dir: Option<String>,
    pub requires_reset: bool,
}

/// 硬件背光与马达状态变化（`DEVICE_STATE`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DeviceStatePayload {
    pub backlight: f64,
    pub backlight_level: u32,
    pub keypad_led: f64,
    pub vibrator: bool,
}

/// 心跳回复负载（`PONG`）。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PongPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ts: Option<f64>,
}

/// 优雅停机确认负载（`SHUTDOWN_ACK`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShutdownAckPayload {
    pub flushed: bool,
}

/// Sidecar 查询前端是否已缓存指定音频（`AUDIO_HAS`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioHasPayload {
    pub id: String,
}

/// 触发指定通道音频播放（`AUDIO_PLAY`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AudioPlayPayload {
    pub ch: u8,
    pub id: String,
    pub volume: f64,
    pub loops: i32,
    pub offset_ms: u64,
}

/// 单通道音频控制负载（`AUDIO_PAUSE` / `AUDIO_RESUME` / `AUDIO_STOP`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioChannelPayload {
    pub ch: u8,
}

/// 单通道音量设置（`AUDIO_VOLUME`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AudioVolumePayload {
    pub ch: u8,
    pub volume: f64,
}

/// 音频输出路由切换（`AUDIO_ROUTE`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioRoutePayload {
    pub route: String,
}

/// LCD 像素帧二进制负载（`FRAME`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FramePayload {
    pub width: u16,
    pub height: u16,
    pub roi_x: u16,
    pub roi_y: u16,
    pub fmt: u8,
    pub pixels: Bytes,
}

/// 摄像头 RGB24 输入帧二进制负载（`CAMERA_FRAME`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CameraFramePayload {
    pub width: u16,
    pub height: u16,
    pub fmt: u8,
    pub rgb24: Bytes,
}

/// 音频 WAV 原始数据下发负载（`AUDIO_LOAD`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AudioLoadPayload {
    pub audio_id: String,
    pub fmt: u8,
    pub audio_bytes: Bytes,
}

/// 截图结果二进制负载（`SCREENSHOT_DATA`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScreenshotPayload {
    pub width: u16,
    pub height: u16,
    pub fmt: u8,
    pub data: Bytes,
}
