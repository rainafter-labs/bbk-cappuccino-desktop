use std::sync::Arc;

use bbk_protocol::{FramePayload, SidecarMessage};
use serde_json::json;
use tauri::ipc::{Channel, InvokeResponseBody, Response};
use tokio::sync::{mpsc, watch, Mutex};
use tokio::task::JoinHandle;

#[derive(Default)]
struct BridgeInner {
    event_tx: Option<mpsc::UnboundedSender<serde_json::Value>>,
    audio_tx: Option<mpsc::UnboundedSender<Vec<u8>>>,
    frame_task: Option<JoinHandle<()>>,
    event_task: Option<JoinHandle<()>>,
    audio_task: Option<JoinHandle<()>>,
}

/// 负责将 sidecar 输出桥接至前端 Tauri IPC 通道。
/// // Why: LCD 视频帧采用 `tokio::sync::watch` 单槽覆盖背压（最新帧胜出），避免前端渲染阻塞时队列无限膨胀导致画面滞后；
/// 控制事件与音频指令则使用无界 MPSC 通道保证严格有序投递。
#[derive(Clone)]
pub struct BridgeHub {
    frame_watch_tx: watch::Sender<Option<(u64, Vec<u8>)>>,
    frame_seq: Arc<std::sync::atomic::AtomicU64>,
    inner: Arc<Mutex<BridgeInner>>,
}

impl Default for BridgeHub {
    fn default() -> Self {
        Self::new()
    }
}

impl BridgeHub {
    pub fn new() -> Self {
        let (frame_watch_tx, _) = watch::channel(None);
        Self {
            frame_watch_tx,
            frame_seq: Arc::new(std::sync::atomic::AtomicU64::new(0)),
            inner: Arc::new(Mutex::new(BridgeInner::default())),
        }
    }

    pub async fn bind_frame_channel(&self, channel: Channel<Response>) {
        let mut rx = self.frame_watch_tx.subscribe();
        let mut inner = self.inner.lock().await;
        if let Some(old) = inner.frame_task.take() {
            old.abort();
        }
        inner.frame_task = Some(tokio::spawn(async move {
            // 每次 watch 状态变更时仅取用最新一帧，跳过中间堆积帧
            loop {
                if rx.changed().await.is_err() {
                    break;
                }
                let latest = rx.borrow_and_update().clone();
                if let Some((_seq, bytes)) = latest {
                    if channel
                        .send(Response::new(InvokeResponseBody::Raw(bytes)))
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }));
    }

    pub async fn bind_event_channel(&self, channel: Channel<serde_json::Value>) {
        let (tx, mut rx) = mpsc::unbounded_channel::<serde_json::Value>();
        let mut inner = self.inner.lock().await;
        if let Some(old) = inner.event_task.take() {
            old.abort();
        }
        inner.event_tx = Some(tx);
        inner.event_task = Some(tokio::spawn(async move {
            while let Some(ev) = rx.recv().await {
                if channel.send(ev).is_err() {
                    break;
                }
            }
        }));
    }

    pub async fn bind_audio_channel(&self, channel: Channel<Response>) {
        let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
        let mut inner = self.inner.lock().await;
        if let Some(old) = inner.audio_task.take() {
            old.abort();
        }
        inner.audio_tx = Some(tx);
        inner.audio_task = Some(tokio::spawn(async move {
            while let Some(packet) = rx.recv().await {
                if channel
                    .send(Response::new(InvokeResponseBody::Raw(packet)))
                    .is_err()
                {
                    break;
                }
            }
        }));
    }

    pub fn publish_frame(&self, frame: &FramePayload) {
        let mut packed = Vec::with_capacity(9 + frame.pixels.len());
        packed.extend_from_slice(&frame.width.to_be_bytes());
        packed.extend_from_slice(&frame.height.to_be_bytes());
        packed.extend_from_slice(&frame.roi_x.to_be_bytes());
        packed.extend_from_slice(&frame.roi_y.to_be_bytes());
        packed.push(frame.fmt);
        packed.extend_from_slice(&frame.pixels);
        let seq = self
            .frame_seq
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            + 1;
        let _ = self.frame_watch_tx.send(Some((seq, packed)));
    }

    pub async fn publish_event_json(&self, val: serde_json::Value) {
        let inner = self.inner.lock().await;
        if let Some(tx) = &inner.event_tx {
            let _ = tx.send(val);
        }
    }

    /// // Why: 音频控制指令与最高 16 MiB 的 `audio_load` WAV 载荷复用同一个有序 Raw 通道，
    /// 用首字节标签 `0x00`（UTF-8 JSON 控制指令）与 `0x01`（原始二进制载荷）严格保持 FIFO 顺序并消除 JSON 数组序列化开销。
    pub async fn publish_audio_packet(&self, packet: Vec<u8>) {
        let inner = self.inner.lock().await;
        if let Some(tx) = &inner.audio_tx {
            let _ = tx.send(packet);
        }
    }

    pub async fn publish_audio_json(&self, val: serde_json::Value) {
        if let Ok(json_bytes) = serde_json::to_vec(&val) {
            let mut packet = Vec::with_capacity(1 + json_bytes.len());
            packet.push(0x00);
            packet.extend_from_slice(&json_bytes);
            self.publish_audio_packet(packet).await;
        }
    }

    pub async fn publish_sidecar_message(&self, msg: SidecarMessage) {
        match msg {
            SidecarMessage::Frame(fp) => {
                self.publish_frame(&fp);
            }
            SidecarMessage::HelloAck(p) => {
                self.publish_event_json(json!({ "type": "hello_ack", "data": p }))
                    .await;
            }
            SidecarMessage::Ready(p) => {
                self.publish_event_json(json!({ "type": "ready", "data": p }))
                    .await;
            }
            SidecarMessage::Stats(p) => {
                self.publish_event_json(json!({ "type": "stats", "data": p }))
                    .await;
            }
            SidecarMessage::Log(p) => {
                self.publish_event_json(json!({ "type": "log", "data": p }))
                    .await;
            }
            SidecarMessage::Error(p) => {
                self.publish_event_json(json!({ "type": "error", "data": p }))
                    .await;
            }
            SidecarMessage::Fatal(p) => {
                self.publish_event_json(json!({ "type": "fatal", "data": p }))
                    .await;
            }
            SidecarMessage::Milestone(p) => {
                self.publish_event_json(json!({ "type": "milestone", "data": p }))
                    .await;
            }
            SidecarMessage::CameraRequest(p) => {
                self.publish_event_json(json!({ "type": "camera_request", "data": p }))
                    .await;
            }
            SidecarMessage::Storage(p) => {
                self.publish_event_json(json!({ "type": "storage", "data": p }))
                    .await;
            }
            SidecarMessage::DeviceState(p) => {
                self.publish_event_json(json!({ "type": "device_state", "data": p }))
                    .await;
            }
            SidecarMessage::ScreenshotData(p) => {
                self.publish_event_json(json!({
                    "type": "screenshot_data",
                    "data": {
                        "width": p.width,
                        "height": p.height,
                        "fmt": p.fmt,
                        "data": p.data.to_vec(),
                    }
                }))
                .await;
            }
            SidecarMessage::Pong(p) => {
                self.publish_event_json(json!({ "type": "pong", "data": p }))
                    .await;
            }
            SidecarMessage::ShutdownAck(p) => {
                self.publish_event_json(json!({ "type": "shutdown_ack", "data": p }))
                    .await;
            }
            SidecarMessage::AudioHas(p) => {
                self.publish_audio_json(json!({ "type": "audio_has", "id": p.id }))
                    .await;
            }
            SidecarMessage::AudioLoad(p) => {
                let id_bytes = p.audio_id.as_bytes();
                if let Ok(id_len) = u16::try_from(id_bytes.len()) {
                    let mut packet = Vec::with_capacity(4 + id_bytes.len() + p.audio_bytes.len());
                    packet.push(0x01);
                    packet.extend_from_slice(&id_len.to_be_bytes());
                    packet.extend_from_slice(id_bytes);
                    packet.push(p.fmt);
                    packet.extend_from_slice(&p.audio_bytes);
                    self.publish_audio_packet(packet).await;
                }
            }
            SidecarMessage::AudioPlay(p) => {
                self.publish_audio_json(json!({
                    "type": "audio_play",
                    "ch": p.ch,
                    "id": p.id,
                    "volume": p.volume,
                    "loops": p.loops,
                    "offsetMs": p.offset_ms,
                }))
                .await;
            }
            SidecarMessage::AudioPause(p) => {
                self.publish_audio_json(json!({ "type": "audio_pause", "ch": p.ch }))
                    .await;
            }
            SidecarMessage::AudioResume(p) => {
                self.publish_audio_json(json!({ "type": "audio_resume", "ch": p.ch }))
                    .await;
            }
            SidecarMessage::AudioStop(p) => {
                self.publish_audio_json(json!({ "type": "audio_stop", "ch": p.ch }))
                    .await;
            }
            SidecarMessage::AudioVolume(p) => {
                self.publish_audio_json(json!({
                    "type": "audio_volume",
                    "ch": p.ch,
                    "volume": p.volume,
                }))
                .await;
            }
            SidecarMessage::AudioRoute(p) => {
                self.publish_audio_json(json!({ "type": "audio_route", "route": p.route }))
                    .await;
            }
        }
    }
}
