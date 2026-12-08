//! 协议消息分发模块：聚合控制面/二进制负载与双向消息枚举编解码。

pub mod binary;
pub mod payloads;

pub use binary::{
    decode_audio_load, decode_camera_frame, decode_lcd_frame, decode_screenshot_data,
    encode_audio_load, encode_camera_frame, encode_lcd_frame, encode_screenshot_data,
};
pub use payloads::*;

use bytes::Bytes;

use crate::{decode_control, encode_control, MsgKind, ProtocolError, RawFrame};

/// 宿主 -> Sidecar 下行消息枚举。
#[derive(Debug, Clone, PartialEq)]
pub enum HostMessage {
    Hello(HelloPayload),
    Boot(BootPayload),
    Key(KeyPayload),
    KeyReleaseAll(EmptyPayload),
    RunControl(RunControlPayload),
    Sd(SdPayload),
    CameraFrame(CameraFramePayload),
    PowerEnv(PowerEnvPayload),
    Screenshot(ScreenshotReqPayload),
    Shutdown(EmptyPayload),
    AudioHasReply(AudioHasReplyPayload),
    Ping(PingPayload),
}

/// Sidecar -> 宿主 上行消息枚举。
#[derive(Debug, Clone, PartialEq)]
pub enum SidecarMessage {
    HelloAck(HelloAckPayload),
    Ready(ReadyPayload),
    Stats(StatsPayload),
    Log(LogPayload),
    Error(ErrorPayload),
    Fatal(FatalPayload),
    Milestone(MilestonePayload),
    Frame(FramePayload),
    CameraRequest(CameraRequestPayload),
    Storage(StoragePayload),
    DeviceState(DeviceStatePayload),
    ScreenshotData(ScreenshotPayload),
    Pong(PongPayload),
    ShutdownAck(ShutdownAckPayload),
    AudioHas(AudioHasPayload),
    AudioLoad(AudioLoadPayload),
    AudioPlay(AudioPlayPayload),
    AudioPause(AudioChannelPayload),
    AudioResume(AudioChannelPayload),
    AudioStop(AudioChannelPayload),
    AudioVolume(AudioVolumePayload),
    AudioRoute(AudioRoutePayload),
}

impl HostMessage {
    /// 获取消息对应的协议帧类型枚举。
    pub fn kind(&self) -> MsgKind {
        match self {
            Self::Hello(_) => MsgKind::Hello,
            Self::Boot(_) => MsgKind::Boot,
            Self::Key(_) => MsgKind::Key,
            Self::KeyReleaseAll(_) => MsgKind::KeyReleaseAll,
            Self::RunControl(_) => MsgKind::RunControl,
            Self::Sd(_) => MsgKind::Sd,
            Self::CameraFrame(_) => MsgKind::CameraFrame,
            Self::PowerEnv(_) => MsgKind::PowerEnv,
            Self::Screenshot(_) => MsgKind::Screenshot,
            Self::Shutdown(_) => MsgKind::Shutdown,
            Self::AudioHasReply(_) => MsgKind::AudioHasReply,
            Self::Ping(_) => MsgKind::Ping,
        }
    }

    /// 编码为带 4 字节大端长度头的线帧。
    pub fn encode(&self, seq: u32) -> Result<Bytes, ProtocolError> {
        match self {
            Self::Hello(p) => encode_control(MsgKind::Hello, seq, p),
            Self::Boot(p) => encode_control(MsgKind::Boot, seq, p),
            Self::Key(p) => encode_control(MsgKind::Key, seq, p),
            Self::KeyReleaseAll(p) => encode_control(MsgKind::KeyReleaseAll, seq, p),
            Self::RunControl(p) => encode_control(MsgKind::RunControl, seq, p),
            Self::Sd(p) => encode_control(MsgKind::Sd, seq, p),
            Self::CameraFrame(p) => encode_camera_frame(seq, p),
            Self::PowerEnv(p) => encode_control(MsgKind::PowerEnv, seq, p),
            Self::Screenshot(p) => encode_control(MsgKind::Screenshot, seq, p),
            Self::Shutdown(p) => encode_control(MsgKind::Shutdown, seq, p),
            Self::AudioHasReply(p) => encode_control(MsgKind::AudioHasReply, seq, p),
            Self::Ping(p) => encode_control(MsgKind::Ping, seq, p),
        }
    }

    /// 从原始线帧解码为强类型宿主消息（拒绝非宿主方向的消息类型）。
    pub fn decode(frame: &RawFrame) -> Result<Self, ProtocolError> {
        match frame.kind {
            MsgKind::Hello => Ok(Self::Hello(decode_control(frame)?)),
            MsgKind::Boot => Ok(Self::Boot(decode_control(frame)?)),
            MsgKind::Key => Ok(Self::Key(decode_control(frame)?)),
            MsgKind::KeyReleaseAll => Ok(Self::KeyReleaseAll(decode_control(frame)?)),
            MsgKind::RunControl => Ok(Self::RunControl(decode_control(frame)?)),
            MsgKind::Sd => Ok(Self::Sd(decode_control(frame)?)),
            MsgKind::CameraFrame => Ok(Self::CameraFrame(decode_camera_frame(frame)?)),
            MsgKind::PowerEnv => Ok(Self::PowerEnv(decode_control(frame)?)),
            MsgKind::Screenshot => Ok(Self::Screenshot(decode_control(frame)?)),
            MsgKind::Shutdown => Ok(Self::Shutdown(decode_control(frame)?)),
            MsgKind::AudioHasReply => Ok(Self::AudioHasReply(decode_control(frame)?)),
            MsgKind::Ping => Ok(Self::Ping(decode_control(frame)?)),
            other => Err(ProtocolError::InvalidBinaryPayload(format!(
                "{} is not a Host -> Sidecar message",
                other.name()
            ))),
        }
    }
}

impl SidecarMessage {
    /// 获取消息对应的协议帧类型枚举。
    pub fn kind(&self) -> MsgKind {
        match self {
            Self::HelloAck(_) => MsgKind::HelloAck,
            Self::Ready(_) => MsgKind::Ready,
            Self::Stats(_) => MsgKind::Stats,
            Self::Log(_) => MsgKind::Log,
            Self::Error(_) => MsgKind::Error,
            Self::Fatal(_) => MsgKind::Fatal,
            Self::Milestone(_) => MsgKind::Milestone,
            Self::Frame(_) => MsgKind::Frame,
            Self::CameraRequest(_) => MsgKind::CameraRequest,
            Self::Storage(_) => MsgKind::Storage,
            Self::DeviceState(_) => MsgKind::DeviceState,
            Self::ScreenshotData(_) => MsgKind::ScreenshotData,
            Self::Pong(_) => MsgKind::Pong,
            Self::ShutdownAck(_) => MsgKind::ShutdownAck,
            Self::AudioHas(_) => MsgKind::AudioHas,
            Self::AudioLoad(_) => MsgKind::AudioLoad,
            Self::AudioPlay(_) => MsgKind::AudioPlay,
            Self::AudioPause(_) => MsgKind::AudioPause,
            Self::AudioResume(_) => MsgKind::AudioResume,
            Self::AudioStop(_) => MsgKind::AudioStop,
            Self::AudioVolume(_) => MsgKind::AudioVolume,
            Self::AudioRoute(_) => MsgKind::AudioRoute,
        }
    }

    /// 编码为带 4 字节大端长度头的线帧。
    pub fn encode(&self, seq: u32) -> Result<Bytes, ProtocolError> {
        match self {
            Self::HelloAck(p) => encode_control(MsgKind::HelloAck, seq, p),
            Self::Ready(p) => encode_control(MsgKind::Ready, seq, p),
            Self::Stats(p) => encode_control(MsgKind::Stats, seq, p),
            Self::Log(p) => encode_control(MsgKind::Log, seq, p),
            Self::Error(p) => encode_control(MsgKind::Error, seq, p),
            Self::Fatal(p) => encode_control(MsgKind::Fatal, seq, p),
            Self::Milestone(p) => encode_control(MsgKind::Milestone, seq, p),
            Self::Frame(p) => encode_lcd_frame(seq, p),
            Self::CameraRequest(p) => encode_control(MsgKind::CameraRequest, seq, p),
            Self::Storage(p) => encode_control(MsgKind::Storage, seq, p),
            Self::DeviceState(p) => encode_control(MsgKind::DeviceState, seq, p),
            Self::ScreenshotData(p) => encode_screenshot_data(seq, p),
            Self::Pong(p) => encode_control(MsgKind::Pong, seq, p),
            Self::ShutdownAck(p) => encode_control(MsgKind::ShutdownAck, seq, p),
            Self::AudioHas(p) => encode_control(MsgKind::AudioHas, seq, p),
            Self::AudioLoad(p) => encode_audio_load(seq, p),
            Self::AudioPlay(p) => encode_control(MsgKind::AudioPlay, seq, p),
            Self::AudioPause(p) => encode_control(MsgKind::AudioPause, seq, p),
            Self::AudioResume(p) => encode_control(MsgKind::AudioResume, seq, p),
            Self::AudioStop(p) => encode_control(MsgKind::AudioStop, seq, p),
            Self::AudioVolume(p) => encode_control(MsgKind::AudioVolume, seq, p),
            Self::AudioRoute(p) => encode_control(MsgKind::AudioRoute, seq, p),
        }
    }

    /// 从原始线帧解码为强类型 Sidecar 消息（拒绝非 Sidecar 方向的消息类型）。
    pub fn decode(frame: &RawFrame) -> Result<Self, ProtocolError> {
        match frame.kind {
            MsgKind::HelloAck => Ok(Self::HelloAck(decode_control(frame)?)),
            MsgKind::Ready => Ok(Self::Ready(decode_control(frame)?)),
            MsgKind::Stats => Ok(Self::Stats(decode_control(frame)?)),
            MsgKind::Log => Ok(Self::Log(decode_control(frame)?)),
            MsgKind::Error => Ok(Self::Error(decode_control(frame)?)),
            MsgKind::Fatal => Ok(Self::Fatal(decode_control(frame)?)),
            MsgKind::Milestone => Ok(Self::Milestone(decode_control(frame)?)),
            MsgKind::Frame => Ok(Self::Frame(decode_lcd_frame(frame)?)),
            MsgKind::CameraRequest => Ok(Self::CameraRequest(decode_control(frame)?)),
            MsgKind::Storage => Ok(Self::Storage(decode_control(frame)?)),
            MsgKind::DeviceState => Ok(Self::DeviceState(decode_control(frame)?)),
            MsgKind::ScreenshotData => Ok(Self::ScreenshotData(decode_screenshot_data(frame)?)),
            MsgKind::Pong => Ok(Self::Pong(decode_control(frame)?)),
            MsgKind::ShutdownAck => Ok(Self::ShutdownAck(decode_control(frame)?)),
            MsgKind::AudioHas => Ok(Self::AudioHas(decode_control(frame)?)),
            MsgKind::AudioLoad => Ok(Self::AudioLoad(decode_audio_load(frame)?)),
            MsgKind::AudioPlay => Ok(Self::AudioPlay(decode_control(frame)?)),
            MsgKind::AudioPause => Ok(Self::AudioPause(decode_control(frame)?)),
            MsgKind::AudioResume => Ok(Self::AudioResume(decode_control(frame)?)),
            MsgKind::AudioStop => Ok(Self::AudioStop(decode_control(frame)?)),
            MsgKind::AudioVolume => Ok(Self::AudioVolume(decode_control(frame)?)),
            MsgKind::AudioRoute => Ok(Self::AudioRoute(decode_control(frame)?)),
            other => Err(ProtocolError::InvalidBinaryPayload(format!(
                "{} is not a Sidecar -> Host message",
                other.name()
            ))),
        }
    }
}
