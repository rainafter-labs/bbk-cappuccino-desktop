use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use bbk_protocol::{
    read_frame_async, satisfies_caret, write_frame_async, EmptyPayload, HelloAckPayload,
    HelloPayload, HostMessage, PingPayload, PongPayload, ProtocolError, ShutdownAckPayload,
    SidecarMessage,
};
use serde_json::json;
use thiserror::Error;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, oneshot, watch, Mutex};
use tokio::task::JoinHandle;

use crate::bridge::BridgeHub;
use crate::sidecar::stderr_buf::StderrDiagnosticBuffer;
use crate::upstream::{LaunchSource, SidecarLaunchSpec, UpstreamError};

#[cfg(test)]
#[path = "handshake_tests.rs"]
mod handshake_tests;

#[derive(Debug, Error)]
pub enum SidecarError {
    #[error("已取消 Sidecar 握手")]
    Cancelled,
    #[error("等待 Sidecar HELLO_ACK 超时（{0:?}）")]
    HandshakeTimeout(Duration),
    #[error("{0}")]
    Upstream(#[from] UpstreamError),
    #[error("Sidecar is not running")]
    NotRunning,
    #[error("Sidecar failed to spawn: {0}")]
    Spawn(#[from] std::io::Error),
    #[error("Protocol error: {0}")]
    Protocol(#[from] ProtocolError),
    #[error("Incompatible protocol version {actual} (expected {expected})")]
    IncompatibleVersion { actual: String, expected: String },
    #[error("Handshake rejected ({code}): {message}")]
    Rejected { code: String, message: String },
    #[error("Sidecar closed unexpectedly during {0}")]
    Closed(&'static str),
    #[error("Sidecar operation timed out after {0:?}")]
    Timeout(Duration),
}

struct ActiveSession {
    child: Child,
    write_tx: mpsc::Sender<Vec<u8>>,
    reader_task: JoinHandle<()>,
    writer_task: JoinHandle<()>,
    stderr_task: JoinHandle<()>,
    heartbeat_task: JoinHandle<()>,
    stopping: Arc<AtomicBool>,
    hello_ack: HelloAckPayload,
}

#[derive(Clone)]
pub struct SidecarSupervisor {
    launch_spec: LaunchSource<SidecarLaunchSpec>,
    bridge: BridgeHub,
    seq: Arc<AtomicU32>,
    session: Arc<Mutex<Option<ActiveSession>>>,
    // Why: 使用独立原子状态位供 `get_runtime_info` 无阻塞读取，避免 sidecar 握手持锁期间阻塞前端初始化查询。
    running: Arc<AtomicBool>,
    lifecycle: Arc<Mutex<()>>,
    cancel_handshake: watch::Sender<()>,
    pong_waiter: Arc<Mutex<Option<oneshot::Sender<PongPayload>>>>,
    shutdown_waiter: Arc<Mutex<Option<oneshot::Sender<ShutdownAckPayload>>>>,
}

impl SidecarSupervisor {
    pub fn new(launch_spec: impl Into<LaunchSource<SidecarLaunchSpec>>, bridge: BridgeHub) -> Self {
        Self {
            launch_spec: launch_spec.into(),
            bridge,
            seq: Arc::new(AtomicU32::new(1)),
            session: Arc::new(Mutex::new(None)),
            running: Arc::new(AtomicBool::new(false)),
            lifecycle: Arc::new(Mutex::new(())),
            cancel_handshake: watch::channel(()).0,
            pong_waiter: Arc::new(Mutex::new(None)),
            shutdown_waiter: Arc::new(Mutex::new(None)),
        }
    }

    pub fn launch_spec(&self) -> Result<SidecarLaunchSpec, UpstreamError> {
        self.launch_spec.resolve()
    }

    fn next_seq(&self) -> u32 {
        self.seq.fetch_add(1, Ordering::Relaxed)
    }

    pub async fn is_running(&self) -> bool {
        self.running.load(Ordering::Acquire)
    }

    pub async fn start(&self) -> Result<HelloAckPayload, SidecarError> {
        if cfg!(target_os = "macos") {
            // Why: mac26 实测重新创建的进程也可能需要 41.7 秒才应答。
            let budget = Duration::from_secs(60);
            self.start_with_budgets(budget, Some(budget)).await
        } else {
            self.start_with_budgets(Duration::from_secs(15), None).await
        }
    }

    async fn start_with_budgets(&self, first: Duration, retry: Option<Duration>) -> Result<HelloAckPayload, SidecarError> {
        let mut cancel = self.cancel_handshake.subscribe();
        let _lifecycle = self.lifecycle.lock().await;
        let result = self.start_once(&mut cancel, first).await;
        // Why: mac26 实测首次握手超时后新进程在一秒内应答；仅重试 HELLO，绝不重放 BOOT。
        if matches!(result, Err(SidecarError::HandshakeTimeout(_))) {
            if let Some(budget) = retry {
                log::warn!("[sidecar] 首次握手超时，已回收进程，重试一次 HELLO");
                return self.start_once(&mut cancel, budget).await;
            }
        }
        result
    }

    async fn start_once(&self, cancel: &mut watch::Receiver<()>, budget: Duration) -> Result<HelloAckPayload, SidecarError> {
        if cancel.has_changed().unwrap_or(false) {
            return Err(SidecarError::Cancelled);
        }
        let mut guard = self.session.lock().await;
        if let Some(existing) = guard.as_ref() {
            return Ok(existing.hello_ack.clone());
        }

        let launch_spec = self.launch_spec()?;
        let started = Instant::now();
        let mut cmd = Command::new(&launch_spec.program);
        crate::process::hide_console_window_tokio(&mut cmd);
        // Why: 开启 `kill_on_drop(true)` 兜底，防止宿主进程异常退出时留下孤儿 sidecar 进程。
        cmd.args(&launch_spec.args)
            .current_dir(&launch_spec.working_dir)
            .env("PYGAME_HIDE_SUPPORT_PROMPT", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn()?;
        log::info!("[sidecar] spawn pid={:?} {:?}", child.id(), started.elapsed());
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| SidecarError::Closed("stdin pipe"))?;
        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| SidecarError::Closed("stdout pipe"))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| SidecarError::Closed("stderr pipe"))?;

        let bridge_stderr = self.bridge.clone();
        let stderr_buf: Arc<Mutex<StderrDiagnosticBuffer>> =
            Arc::new(Mutex::new(StderrDiagnosticBuffer::new()));
        let stderr_buf_writer = stderr_buf.clone();
        let stderr_task = tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                log::debug!("[sidecar:stderr] {line}");
                {
                    stderr_buf_writer.lock().await.push_line(line.clone());
                }
                bridge_stderr
                    .publish_event_json(json!({
                        "type": "log",
                        "data": { "level": "debug", "tag": "sidecar.stderr", "message": line }
                    }))
                    .await;
            }
        });

        // Why: 在派生长期读写循环任务前先完成 HELLO/HELLO_ACK 握手与版本协商，确保协议不兼容或进程启动失败能在第一时间暴露。
        let hello_seq = self.next_seq();
        let hello_bytes = HostMessage::Hello(HelloPayload {
            min_version: "1.0".to_string(),
            max_version: "1.999".to_string(),
            client: Some(concat!("bbk-cappuccino-desktop/", env!("CARGO_PKG_VERSION")).to_string()),
            capabilities: Some(vec![
                "audio_protocol".to_string(),
                "audio_wav_chunks".to_string(),
                "audio_encoded".to_string(),
                "camera_external".to_string(),
                "device_state".to_string(),
            ]),
        })
        .encode(hello_seq)?;

        if let Err(err) = write_frame_async(&mut stdin, &hello_bytes).await {
            stderr_task.abort();
            let _ = child.kill().await;
            return Err(err.into());
        }

        let handshake = async {
            loop {
                let raw = read_frame_async(&mut stdout)
                    .await?
                    .ok_or(SidecarError::Closed("hello handshake"))?;
                match SidecarMessage::decode(&raw)? {
                    SidecarMessage::HelloAck(ack) => return Ok(ack),
                    SidecarMessage::Error(err) => {
                        return Err(SidecarError::Rejected {
                            code: err.code,
                            message: err.message,
                        })
                    }
                    SidecarMessage::Fatal(f) => {
                        return Err(SidecarError::Rejected {
                            code: f.code,
                            message: f.message,
                        })
                    }
                    other => {
                        self.bridge.publish_sidecar_message(other).await;
                    }
                }
            }
        };
        let ack_res = tokio::select! {
            _ = cancel.changed() => Ok(Err(SidecarError::Cancelled)),
            result = tokio::time::timeout(budget, handshake) => result,
        };
        let ack = match ack_res {
            Ok(Ok(ack)) => ack,
            Ok(Err(err)) => {
                stderr_task.abort();
                let _ = child.kill().await;
                return Err(err);
            }
            Err(_) => {
                stderr_task.abort();
                let _ = child.kill().await;
                return Err(SidecarError::HandshakeTimeout(budget));
            }
        };

        log::info!("[sidecar] HELLO_ACK pid={:?} {:?}", child.id(), started.elapsed());
        let ok = satisfies_caret(&ack.protocol_version, &launch_spec.protocol_constraint)?;
        if !ok {
            stderr_task.abort();
            let _ = child.kill().await;
            return Err(SidecarError::IncompatibleVersion {
                actual: ack.protocol_version,
                expected: launch_spec.protocol_constraint,
            });
        }

        let stopping = Arc::new(AtomicBool::new(false));
        let (write_tx, mut write_rx) = mpsc::channel::<Vec<u8>>(128);
        let writer_task = tokio::spawn(async move {
            while let Some(bytes) = write_rx.recv().await {
                if let Err(err) = write_frame_async(&mut stdin, &bytes).await {
                    log::error!("[sidecar:writer] write error: {err}");
                    break;
                }
            }
        });

        let bridge_reader = self.bridge.clone();
        let pong_waiter = self.pong_waiter.clone();
        let shutdown_waiter = self.shutdown_waiter.clone();
        let session_ref = self.session.clone();
        let running_reader = self.running.clone();
        let stopping_reader = stopping.clone();
        let stderr_buf_reader = stderr_buf.clone();
        let reader_task = tokio::spawn(async move {
            let mut wire_error_msg: Option<String> = None;
            let mut saw_fatal_msg = false;
            let mut phase = "HELLO_ACK";
            loop {
                match read_frame_async(&mut stdout).await {
                    Ok(Some(raw)) => match SidecarMessage::decode(&raw) {
                        Ok(msg) => {
                            let next = match &msg {
                                SidecarMessage::Ready(_) => "READY",
                                SidecarMessage::Frame(_) => "FRAME",
                                _ => phase,
                            };
                            if next != phase {
                                phase = next;
                                log::info!("[sidecar] {phase} {:?}", started.elapsed());
                            }
                            if let SidecarMessage::Pong(ref pong) = msg {
                                if let Some(tx) = pong_waiter.lock().await.take() {
                                    let _ = tx.send(pong.clone());
                                }
                            } else if let SidecarMessage::ShutdownAck(ref ack) = msg {
                                if let Some(tx) = shutdown_waiter.lock().await.take() {
                                    let _ = tx.send(ack.clone());
                                }
                            } else if matches!(msg, SidecarMessage::Fatal(_)) {
                                saw_fatal_msg = true;
                            }
                            bridge_reader.publish_sidecar_message(msg).await;
                        }
                        Err(err) => {
                            log::error!("[sidecar:reader] decode error: {err}");
                            bridge_reader
                                .publish_event_json(json!({
                                    "type": "error",
                                    "data": { "code": "decode_error", "message": err.to_string(), "fatal": false }
                                }))
                                .await;
                        }
                    },
                    Ok(None) => {
                        log::info!("[sidecar:reader] stdout EOF");
                        break;
                    }
                    Err(err) => {
                        log::error!("[sidecar:reader] wire error: {err}");
                        wire_error_msg = Some(err.to_string());
                        break;
                    }
                }
            }

            // Why: 非主动 `stop()` 触发的 EOF/断线说明 sidecar 异常崩溃或提前退出；必须清理 `session` 槽位防止 `is_running()` 卡死在 true 并通知前端一键重启。
            if !stopping_reader.load(Ordering::SeqCst) {
                // Why: 发布本次退出事件前保持槽位互斥，防止旧 fatal 覆盖重连后的状态。
                let mut slot = session_ref.lock().await;
                if !slot.as_ref().is_some_and(|s| Arc::ptr_eq(&s.stopping, &stopping_reader)) {
                    return;
                }
                let mut exit_desc = "unexpected stdout EOF".to_string();
                if let Some(mut active) = slot.take() {
                    running_reader.store(false, Ordering::Release);
                    active.heartbeat_task.abort();
                    active.writer_task.abort();
                    match tokio::time::timeout(Duration::from_millis(500), active.child.wait()).await {
                        Ok(Ok(status)) => {
                            exit_desc = format!("sidecar exited ({status})");
                        }
                        Err(_) => {
                            let _ = active.child.kill().await;
                            exit_desc = "sidecar pipe closed unexpectedly".to_string();
                        }
                        Ok(Err(err)) => {
                            exit_desc = format!("sidecar wait error: {err}");
                        }
                    }
                    if tokio::time::timeout(Duration::from_millis(250), &mut active.stderr_task).await.is_err() {
                        active.stderr_task.abort();
                    }
                }
                // Why: 若 sidecar 退出前已通过二进制协议主动发送结构化 FATAL 帧，则保留该精确报错，不再用泛化退出事件覆盖前端提示。
                if !saw_fatal_msg {
                    let detail = stderr_buf_reader.lock().await.format_detail();
                    let (code, message) = if let Some(werr) = wire_error_msg {
                        ("wire_error", format!("{exit_desc}: {werr}"))
                    } else {
                        ("sidecar_exited", exit_desc)
                    };
                    bridge_reader
                        .publish_event_json(json!({
                            "type": "fatal",
                            "data": {
                                "code": code,
                                "message": format!("{message} (last stage: {phase}, elapsed: {:?})", started.elapsed()),
                                "detail": detail,
                            }
                        }))
                        .await;
                }
            }
        });

        let seq_hb = self.seq.clone();
        let tx_hb = write_tx.clone();
        let heartbeat_task = tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(2));
            interval.tick().await;
            loop {
                interval.tick().await;
                let s = seq_hb.fetch_add(1, Ordering::Relaxed);
                let now_ms = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs_f64() * 1000.0)
                    .unwrap_or(0.0);
                if let Ok(bytes) = HostMessage::Ping(PingPayload { ts: Some(now_ms) }).encode(s) {
                    if tx_hb.send(bytes.to_vec()).await.is_err() {
                        break;
                    }
                }
            }
        });

        self.bridge
            .publish_sidecar_message(SidecarMessage::HelloAck(ack.clone()))
            .await;

        *guard = Some(ActiveSession {
            child,
            write_tx,
            reader_task,
            writer_task,
            stderr_task,
            heartbeat_task,
            stopping,
            hello_ack: ack.clone(),
        });
        self.running.store(true, Ordering::Release);

        Ok(ack)
    }

    pub async fn send_message(&self, msg: HostMessage) -> Result<u32, SidecarError> {
        let tx = {
            let guard = self.session.lock().await;
            let active = guard.as_ref().ok_or(SidecarError::NotRunning)?;
            active.write_tx.clone()
        };
        let seq = self.next_seq();
        let bytes = msg.encode(seq)?;
        tx.send(bytes.to_vec())
            .await
            .map_err(|_| SidecarError::Closed("stdin writer channel"))?;
        Ok(seq)
    }

    pub async fn ping(&self, ts: Option<f64>) -> Result<(PongPayload, f64), SidecarError> {
        let (tx, rx) = oneshot::channel();
        {
            let mut waiter = self.pong_waiter.lock().await;
            *waiter = Some(tx);
        }
        let started = Instant::now();
        self.send_message(HostMessage::Ping(PingPayload { ts }))
            .await?;
        let pong = tokio::time::timeout(Duration::from_secs(5), rx)
            .await
            .map_err(|_| SidecarError::Timeout(Duration::from_secs(5)))?
            .map_err(|_| SidecarError::Closed("pong waiter"))?;
        Ok((pong, started.elapsed().as_secs_f64() * 1000.0))
    }

    pub async fn stop(&self) -> Result<ShutdownAckPayload, SidecarError> {
        self.cancel_handshake.send_replace(());
        let _lifecycle = self.lifecycle.lock().await;
        let mut active = {
            let mut guard = self.session.lock().await;
            match guard.take() {
                Some(s) => {
                    self.running.store(false, Ordering::Release);
                    s
                }
                None => {
                    self.running.store(false, Ordering::Release);
                    return Ok(ShutdownAckPayload { flushed: true });
                }
            }
        };

        active.stopping.store(true, Ordering::SeqCst);
        active.heartbeat_task.abort();

        let (tx, rx) = oneshot::channel();
        {
            let mut waiter = self.shutdown_waiter.lock().await;
            *waiter = Some(tx);
        }

        let seq = self.next_seq();
        if let Ok(bytes) = HostMessage::Shutdown(EmptyPayload {}).encode(seq) {
            let _ = active.write_tx.send(bytes.to_vec()).await;
        }

        let ack = match tokio::time::timeout(Duration::from_secs(3), rx).await {
            Ok(Ok(ack)) => ack,
            _ => ShutdownAckPayload { flushed: false },
        };

        drop(active.write_tx);
        let _ = tokio::time::timeout(Duration::from_secs(2), active.child.wait()).await;
        let _ = active.child.kill().await;
        active.reader_task.abort();
        active.writer_task.abort();
        active.stderr_task.abort();
        Ok(ack)
    }

    pub async fn restart(&self) -> Result<HelloAckPayload, SidecarError> {
        let _ = self.stop().await;
        self.start().await
    }
}
