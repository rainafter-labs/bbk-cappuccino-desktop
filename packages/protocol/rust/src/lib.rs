//! 与 `mtk6235-sidecar` 通信的二进制协议 v1 定义、编解码、版本协商与严格边界校验。

pub mod messages;
pub mod msgpack_guard;
pub mod wire;

pub use messages::{
    AudioChannelPayload, AudioHasPayload, AudioHasReplyPayload, AudioLoadPayload, AudioPlayPayload,
    AudioRoutePayload, AudioVolumePayload, BootPayload, CameraFramePayload, CameraRequestPayload,
    DeviceStatePayload, EmptyPayload, ErrorPayload, FatalPayload, FramePayload, HelloAckPayload,
    HelloPayload, HostMessage, KeyPayload, LogPayload, MilestonePayload, PingPayload, PongPayload,
    PowerEnvPayload, ReadyPayload, RunControlPayload, ScreenshotPayload, ScreenshotReqPayload,
    SdPayload, ShutdownAckPayload, SidecarMessage, StatsPayload, StoragePayload,
};
pub use msgpack_guard::{decode_control, encode_control};
pub use wire::{
    decode_frame, encode_frame, read_frame_async, read_frame_sync, write_frame_async,
    write_frame_sync, RawFrame,
};

use thiserror::Error;

pub const PROTOCOL_VERSION: &str = "1.0";
pub const PROTOCOL_MAJOR: u32 = 1;
pub const PROTOCOL_MINOR: u32 = 0;

pub const MIN_FRAME_LEN: usize = 5; // kind(1) + seq(4)
pub const MAX_CONTROL_PAYLOAD_BYTES: usize = 1_048_576; // 1 MiB
pub const MAX_AUDIO_PAYLOAD_BYTES: usize = 16_777_216; // 16 MiB (includes 33-byte header)
pub const MAX_FRAME_PIXELS_BYTES: usize = 240 * 320 * 4; // 307,200 B
pub const MAX_CAMERA_PAYLOAD_BYTES: usize = 1920 * 1080 * 3 + 5; // 6,220,805 B
pub const MAX_SCREENSHOT_PAYLOAD_BYTES: usize = 4_194_304; // 4 MiB
pub const MAX_WIRE_LEN: usize = 5 + MAX_AUDIO_PAYLOAD_BYTES + 1024; // 16,778,245 B
pub const MSGPACK_MAX_DEPTH: usize = 32;

pub const LCD_HDR_SIZE: usize = 9; // >HHHHB
pub const CAM_HDR_SIZE: usize = 5; // >HHB
pub const SCREENSHOT_HDR_SIZE: usize = 5; // >HHB
pub const AUDIO_LOAD_HDR_SIZE: usize = 33; // >32sB

pub const PIXEL_FMT_RGB24: u8 = 0;
pub const PIXEL_FMT_RGB565: u8 = 1;
pub const SCREENSHOT_FMT_RGB24: u8 = 0;
pub const SCREENSHOT_FMT_PNG: u8 = 1;
pub const AUDIO_FMT_WAV: u8 = 0;
pub const AUDIO_FMT_WAV_CHUNK: u8 = 1;
pub const AUDIO_FMT_ENCODED: u8 = 2;
pub const AUDIO_FMT_ENCODED_CHUNK: u8 = 3;
pub const MAX_WAV_BYTES: usize = 128 * 1024 * 1024;

#[derive(Debug, Error)]
pub enum ProtocolError {
    #[error("Invalid protocol version string: {0}")]
    InvalidVersion(String),

    #[error("Incompatible protocol version: {0}")]
    IncompatibleVersion(String),

    #[error("Unknown protocol message kind: 0x{0:02x}")]
    UnknownKind(u8),

    #[error("Wire buffer error: {0}")]
    WireFormat(String),

    #[error("Payload size {actual} exceeds limit {limit} for {context}")]
    PayloadLimitExceeded {
        context: &'static str,
        actual: usize,
        limit: usize,
    },

    #[error("MessagePack validation/codec error: {0}")]
    MsgPack(String),

    #[error("Invalid binary payload for {0}")]
    InvalidBinaryPayload(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum MsgKind {
    // Host -> Sidecar (0x01 - 0x0C)
    Hello = 0x01,
    Boot = 0x02,
    Key = 0x03,
    KeyReleaseAll = 0x04,
    RunControl = 0x05,
    Sd = 0x06,
    CameraFrame = 0x07,
    PowerEnv = 0x08,
    Screenshot = 0x09,
    Shutdown = 0x0A,
    AudioHasReply = 0x0B,
    Ping = 0x0C,

    // Sidecar -> Host (0x81 - 0x97)
    HelloAck = 0x81,
    Ready = 0x82,
    Stats = 0x83,
    Log = 0x84,
    Error = 0x85,
    Fatal = 0x86,
    Milestone = 0x87,
    Frame = 0x88,
    CameraRequest = 0x89,
    Storage = 0x8A,
    DeviceState = 0x8B,
    ScreenshotData = 0x8C,
    Pong = 0x8D,
    ShutdownAck = 0x8E,
    AudioHas = 0x90,
    AudioLoad = 0x91,
    AudioPlay = 0x92,
    AudioPause = 0x93,
    AudioResume = 0x94,
    AudioStop = 0x95,
    AudioVolume = 0x96,
    AudioRoute = 0x97,
}

impl MsgKind {
    pub fn is_binary(self) -> bool {
        matches!(
            self,
            Self::CameraFrame | Self::Frame | Self::ScreenshotData | Self::AudioLoad
        )
    }

    pub fn max_payload_bytes(self) -> usize {
        match self {
            Self::Frame => LCD_HDR_SIZE + MAX_FRAME_PIXELS_BYTES,
            Self::CameraFrame => MAX_CAMERA_PAYLOAD_BYTES,
            Self::ScreenshotData => MAX_SCREENSHOT_PAYLOAD_BYTES,
            Self::AudioLoad => MAX_AUDIO_PAYLOAD_BYTES,
            _ => MAX_CONTROL_PAYLOAD_BYTES,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Hello => "HELLO",
            Self::Boot => "BOOT",
            Self::Key => "KEY",
            Self::KeyReleaseAll => "KEY_RELEASE_ALL",
            Self::RunControl => "RUN_CONTROL",
            Self::Sd => "SD",
            Self::CameraFrame => "CAMERA_FRAME",
            Self::PowerEnv => "POWER_ENV",
            Self::Screenshot => "SCREENSHOT",
            Self::Shutdown => "SHUTDOWN",
            Self::AudioHasReply => "AUDIO_HAS_REPLY",
            Self::Ping => "PING",
            Self::HelloAck => "HELLO_ACK",
            Self::Ready => "READY",
            Self::Stats => "STATS",
            Self::Log => "LOG",
            Self::Error => "ERROR",
            Self::Fatal => "FATAL",
            Self::Milestone => "MILESTONE",
            Self::Frame => "FRAME",
            Self::CameraRequest => "CAMERA_REQUEST",
            Self::Storage => "STORAGE",
            Self::DeviceState => "DEVICE_STATE",
            Self::ScreenshotData => "SCREENSHOT_DATA",
            Self::Pong => "PONG",
            Self::ShutdownAck => "SHUTDOWN_ACK",
            Self::AudioHas => "AUDIO_HAS",
            Self::AudioLoad => "AUDIO_LOAD",
            Self::AudioPlay => "AUDIO_PLAY",
            Self::AudioPause => "AUDIO_PAUSE",
            Self::AudioResume => "AUDIO_RESUME",
            Self::AudioStop => "AUDIO_STOP",
            Self::AudioVolume => "AUDIO_VOLUME",
            Self::AudioRoute => "AUDIO_ROUTE",
        }
    }
}

impl TryFrom<u8> for MsgKind {
    type Error = ProtocolError;

    // Why: MsgKind 自身包含 Error 变体，返回类型必须显式写出 `Result<Self, ProtocolError>`，以免被 `Self::Error` 遮蔽。
    fn try_from(value: u8) -> Result<Self, ProtocolError> {
        match value {
            0x01 => Ok(Self::Hello),
            0x02 => Ok(Self::Boot),
            0x03 => Ok(Self::Key),
            0x04 => Ok(Self::KeyReleaseAll),
            0x05 => Ok(Self::RunControl),
            0x06 => Ok(Self::Sd),
            0x07 => Ok(Self::CameraFrame),
            0x08 => Ok(Self::PowerEnv),
            0x09 => Ok(Self::Screenshot),
            0x0A => Ok(Self::Shutdown),
            0x0B => Ok(Self::AudioHasReply),
            0x0C => Ok(Self::Ping),
            0x81 => Ok(Self::HelloAck),
            0x82 => Ok(Self::Ready),
            0x83 => Ok(Self::Stats),
            0x84 => Ok(Self::Log),
            0x85 => Ok(Self::Error),
            0x86 => Ok(Self::Fatal),
            0x87 => Ok(Self::Milestone),
            0x88 => Ok(Self::Frame),
            0x89 => Ok(Self::CameraRequest),
            0x8A => Ok(Self::Storage),
            0x8B => Ok(Self::DeviceState),
            0x8C => Ok(Self::ScreenshotData),
            0x8D => Ok(Self::Pong),
            0x8E => Ok(Self::ShutdownAck),
            0x90 => Ok(Self::AudioHas),
            0x91 => Ok(Self::AudioLoad),
            0x92 => Ok(Self::AudioPlay),
            0x93 => Ok(Self::AudioPause),
            0x94 => Ok(Self::AudioResume),
            0x95 => Ok(Self::AudioStop),
            0x96 => Ok(Self::AudioVolume),
            0x97 => Ok(Self::AudioRoute),
            other => Err(ProtocolError::UnknownKind(other)),
        }
    }
}

/// 解析严格的 `MAJOR.MINOR` ASCII 版本号字符串。
pub fn parse_version(ver: &str) -> Result<(u32, u32), ProtocolError> {
    let trimmed = ver.trim();
    let (maj_s, min_s) = trimmed
        .split_once('.')
        .ok_or_else(|| ProtocolError::InvalidVersion(ver.to_string()))?;
    if maj_s.is_empty()
        || min_s.is_empty()
        || !maj_s.bytes().all(|b| b.is_ascii_digit())
        || !min_s.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(ProtocolError::InvalidVersion(ver.to_string()));
    }
    let maj = maj_s
        .parse::<u32>()
        .map_err(|_| ProtocolError::InvalidVersion(ver.to_string()))?;
    let min = min_s
        .parse::<u32>()
        .map_err(|_| ProtocolError::InvalidVersion(ver.to_string()))?;
    Ok((maj, min))
}

/// 校验实际版本（`MAJOR.MINOR`）是否满足 `^1.0` 这类插入符号（caret）兼容约束。
pub fn satisfies_caret(actual: &str, constraint: &str) -> Result<bool, ProtocolError> {
    let trimmed = constraint.trim();
    let req = trimmed
        .strip_prefix('^')
        .ok_or_else(|| ProtocolError::InvalidVersion(constraint.to_string()))?;
    let (act_maj, act_min) = parse_version(actual)?;
    let (req_maj, req_min) = parse_version(req)?;
    Ok(act_maj == req_maj && act_min >= req_min)
}

/// 根据客户端 `[min_version, max_version]` 与服务端 `(major, minor)` 协商双方一致的协议版本。
pub fn negotiate_version(
    client_min: &str,
    client_max: &str,
    server_major: u32,
    server_minor: u32,
) -> Result<String, ProtocolError> {
    let c_min = parse_version(client_min)?;
    let c_max = parse_version(client_max)?;
    if c_min > c_max {
        return Err(ProtocolError::IncompatibleVersion(format!(
            "Invalid range: {client_min} > {client_max}"
        )));
    }
    let (min_maj, min_min) = c_min;
    let (max_maj, max_min) = c_max;
    if !(min_maj <= server_major && server_major <= max_maj) {
        return Err(ProtocolError::IncompatibleVersion(format!(
            "client=[{client_min}, {client_max}], server={server_major}.{server_minor}"
        )));
    }
    if min_maj == server_major && min_min > server_minor {
        return Err(ProtocolError::IncompatibleVersion(format!(
            "client requires newer minor {client_min} than server {server_major}.{server_minor}"
        )));
    }
    let neg_minor = if max_maj > server_major {
        server_minor
    } else {
        server_minor.min(max_min)
    };
    Ok(format!("{server_major}.{neg_minor}"))
}
