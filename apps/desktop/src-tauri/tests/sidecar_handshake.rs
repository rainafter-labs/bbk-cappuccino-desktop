use bbk_cappuccino_desktop::bridge::BridgeHub;
use bbk_cappuccino_desktop::sidecar::{SidecarError, SidecarSupervisor};
use bbk_cappuccino_desktop::upstream::UpstreamConfig;
use bbk_protocol::{HostMessage, KeyPayload};
use serde_json::Value;
use tauri::ipc::Channel;
use tokio::sync::mpsc;

#[tokio::test]
async fn real_sidecar_handshake_ping_not_booted_and_shutdown() {
    let upstream = UpstreamConfig::load_default().expect("load upstream config");
    let spec = upstream.launch_spec().expect("build launch spec");
    assert_eq!(spec.mode, "local");

    let bridge = BridgeHub::new();
    let (ev_tx, mut ev_rx) = mpsc::unbounded_channel::<Value>();
    bridge
        .bind_event_channel(Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(s) = body {
                if let Ok(v) = serde_json::from_str::<Value>(&s) {
                    let _ = ev_tx.send(v);
                }
            }
            Ok(())
        }))
        .await;

    let supervisor = SidecarSupervisor::new(spec, bridge);

    // 1. 协议握手: hello -> hello_ack
    let ack = supervisor.start().await.expect("start sidecar & hello");
    assert_eq!(ack.protocol_version, "1.0");
    assert!(!ack.package_version.is_empty());

    // 2. 心跳探测: ping -> pong
    let (pong, rtt_ms) = supervisor.ping(Some(42.5)).await.expect("ping -> pong");
    assert_eq!(pong.ts, Some(42.5));
    assert!(rtt_ms >= 0.0);

    // 3. 冷启动未 boot 状态发按键: 应显式返回 error(code="not_booted") 并携带 ref_seq
    let key_seq = supervisor
        .send_message(HostMessage::Key(KeyPayload {
            code: "OK".to_string(),
            down: true,
        }))
        .await
        .expect("send key before boot");

    let mut saw_not_booted = false;
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
    while tokio::time::Instant::now() < deadline {
        match tokio::time::timeout(std::time::Duration::from_millis(500), ev_rx.recv()).await {
            Ok(Some(ev)) => {
                if ev.get("type").and_then(|v| v.as_str()) == Some("error")
                    && ev.pointer("/data/code").and_then(|v| v.as_str()) == Some("not_booted")
                {
                    assert_eq!(
                        ev.pointer("/data/ref_seq").and_then(|v| v.as_u64()),
                        Some(key_seq as u64)
                    );
                    saw_not_booted = true;
                    break;
                }
            }
            _ => continue,
        }
    }
    assert!(
        saw_not_booted,
        "expected error(code='not_booted') before boot"
    );

    // 4. 优雅停机: shutdown -> shutdown_ack(flushed=true)
    let shutdown_ack = supervisor.stop().await.expect("stop sidecar");
    assert!(shutdown_ack.flushed);
    assert!(!supervisor.is_running().await);

    // 停机后继续发送消息应明确返回 SidecarError::NotRunning
    let err = supervisor
        .send_message(HostMessage::Key(KeyPayload {
            code: "OK".to_string(),
            down: false,
        }))
        .await
        .expect_err("expected NotRunning after stop");
    assert!(matches!(err, SidecarError::NotRunning));
}
