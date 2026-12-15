use bbk_cappuccino_desktop::bridge::BridgeHub;
use bbk_cappuccino_desktop::firmware::FirmwareVault;
use bbk_cappuccino_desktop::sidecar::{SidecarError, SidecarSupervisor};
use bbk_cappuccino_desktop::upstream::UpstreamConfig;
use bbk_protocol::{
    AudioHasReplyPayload, BootPayload, HostMessage, KeyPayload, ScreenshotReqPayload,
};
use serde_json::Value;
use tauri::ipc::{Channel, InvokeResponseBody};
use tokio::sync::mpsc;

#[tokio::test]
async fn real_sidecar_handshake_ping_not_booted_and_shutdown() {
    // Why: 打包后从实际交付目录读取清单，避免工作区 vendor 掩盖缺失或不可执行的 Sidecar。
    let upstream = match std::env::var_os("BBK_PACKAGED_ROOT") {
        Some(root) => UpstreamConfig::load_packaged(std::path::Path::new(&root)),
        None => UpstreamConfig::load_default(),
    }
    .expect("load upstream config");
    let spec = upstream.launch_spec().expect("build launch spec");
    let expected_version = spec.emulator_version.clone();
    if std::env::var_os("BBK_RELEASE_LOCK").is_some()
        || std::env::var_os("BBK_PACKAGED_ROOT").is_some()
    {
        assert_eq!(spec.mode, "release");
    }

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
    assert_eq!(ack.package_version, expected_version);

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

#[tokio::test]
async fn stop_cancels_pending_hello_and_allows_retry() {
    let upstream = UpstreamConfig::load_default().unwrap();
    let mut spec = upstream.launch_spec().unwrap();
    let marker = std::env::temp_dir().join(format!("bbk-handshake-{}", std::process::id()));
    let _ = std::fs::remove_file(&marker);
    spec.program = if cfg!(windows) { "python" } else { "python3" }.into();
    // Why: 第一次启动阻塞握手，第二次发送正常金标，验证取消后同一 supervisor 可复用。
    spec.args = vec![
        "-c".into(),
        "import sys,time,pathlib\np=pathlib.Path(sys.argv[1])\nif not p.exists(): p.touch(); time.sleep(90)\nsys.stdout.buffer.write(pathlib.Path(sys.argv[2]).read_bytes()); sys.stdout.buffer.flush(); sys.stdin.buffer.read()".into(),
        marker.to_string_lossy().into_owned(),
        upstream.repo_root.join("vendor/emulator/fixtures/v1/hello_ack.bin").to_string_lossy().into_owned(),
    ];
    let supervisor = SidecarSupervisor::new(spec, BridgeHub::new());
    let worker = supervisor.clone();
    let start = tokio::spawn(async move { worker.start().await });
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        while !marker.exists() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    }).await.expect("测试进程已启动");
    supervisor.stop().await.unwrap();
    assert!(matches!(start.await.unwrap(), Err(SidecarError::Cancelled)));
    assert!(!supervisor.is_running().await);
    supervisor.start().await.expect("取消后重新握手");
    supervisor.stop().await.unwrap();
    std::fs::remove_file(marker).unwrap();
}

#[tokio::test]
async fn unexpected_sidecar_exit_clears_session_and_emits_fatal() {
    let upstream = UpstreamConfig::load_default().expect("load upstream config");
    let mut spec = upstream.launch_spec().expect("build launch spec");
    // Why: 使用已验证的握手金标，发行版环境无需安装模拟器源码也能测试异常退出。
    let fixture = upstream.repo_root.join("vendor/emulator/fixtures/v1/hello_ack.bin");
    spec.program = if cfg!(windows) { "python" } else { "python3" }.into();
    spec.args = vec![
        "-c".into(),
        r#"
import os, sys, time
with open(sys.argv[1], "rb") as fixture:
    assert sys.stdin.buffer.read(1)
    sys.stdout.buffer.write(fixture.read())
    sys.stdout.buffer.flush()
print("crash-sentinel-stderr", file=sys.stderr, flush=True)
time.sleep(0.15)
os._exit(42)
"#.into(),
        fixture.to_string_lossy().into_owned(),
    ];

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
    let ack = supervisor.start().await.expect("start crashing sidecar");
    assert_eq!(ack.protocol_version, "1.0");
    assert!(supervisor.is_running().await);

    let mut saw_fatal_exit = false;
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
    while tokio::time::Instant::now() < deadline {
        match tokio::time::timeout(std::time::Duration::from_millis(500), ev_rx.recv()).await {
            Ok(Some(ev)) => {
                if ev.get("type").and_then(|v| v.as_str()) == Some("fatal")
                    && ev.pointer("/data/code").and_then(|v| v.as_str()) == Some("sidecar_exited")
                {
                    let detail = ev.pointer("/data/detail").and_then(|v| v.as_str()).unwrap_or("");
                    assert!(detail.contains("crash-sentinel-stderr"), "detail={detail}");
                    let message = ev.pointer("/data/message").and_then(|v| v.as_str()).unwrap();
                    assert!(message.contains("HELLO_ACK") && message.contains("42"), "{message}");
                    saw_fatal_exit = true;
                    break;
                }
            }
            _ => continue,
        }
    }
    assert!(saw_fatal_exit, "expected fatal(code='sidecar_exited')");
    assert!(
        !supervisor.is_running().await,
        "session must be cleared after unexpected exit"
    );
}

#[tokio::test]
async fn real_firmware_e2e_probe_boot_key_audio_screenshot_shutdown() {
    let upstream = UpstreamConfig::load_default().expect("load upstream config");
    let Some(fw_dir) = upstream.detect_default_firmware_dir() else {
        eprintln!("[skip] no local default firmware configured in emulator.toml");
        return;
    };

    let tmp_data = std::env::temp_dir().join(format!("bbk_e2e_fw_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_data);
    std::fs::create_dir_all(&tmp_data).unwrap();

    let tool_spec = upstream.tool_launch_spec().expect("tool spec");
    let vault = FirmwareVault::new(tmp_data.clone(), tool_spec);
    let probe = vault
        .probe_dir(&fw_dir)
        .await
        .expect("probe local default firmware");
    assert!(probe.rom.bytes > 0);
    assert!(probe.symbols.count > 0);

    let bridge = BridgeHub::new();
    let (ev_tx, mut ev_rx) = mpsc::unbounded_channel::<Value>();
    let (frame_tx, mut frame_rx) = mpsc::unbounded_channel::<Vec<u8>>();
    let (audio_tx, mut audio_rx) = mpsc::unbounded_channel::<Vec<u8>>();

    bridge
        .bind_event_channel(Channel::new(move |body| {
            if let InvokeResponseBody::Json(s) = body {
                if let Ok(v) = serde_json::from_str::<Value>(&s) {
                    let _ = ev_tx.send(v);
                }
            }
            Ok(())
        }))
        .await;
    bridge
        .bind_frame_channel(Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = body {
                let _ = frame_tx.send(bytes);
            }
            Ok(())
        }))
        .await;
    bridge
        .bind_audio_channel(Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = body {
                let _ = audio_tx.send(bytes);
            }
            Ok(())
        }))
        .await;

    let spec = upstream.launch_spec().expect("launch spec");
    let supervisor = SidecarSupervisor::new(spec, bridge);
    let _ack = supervisor.start().await.expect("start sidecar");

    // 后台消费音频通道，对 audio_has 及时应答并统计音频包
    let sup_audio = supervisor.clone();
    let audio_task = tokio::spawn(async move {
        let mut audio_packets = 0usize;
        while let Some(pkt) = audio_rx.recv().await {
            audio_packets += 1;
            if pkt.first() == Some(&0x00) {
                if let Ok(v) = serde_json::from_slice::<Value>(&pkt[1..]) {
                    if v.get("type").and_then(|t| t.as_str()) == Some("audio_has") {
                        if let Some(id) = v.get("id").and_then(|s| s.as_str()) {
                            let _ = sup_audio
                                .send_message(HostMessage::AudioHasReply(AudioHasReplyPayload {
                                    id: id.to_string(),
                                    has: false,
                                }))
                                .await;
                        }
                    }
                }
            }
        }
        audio_packets
    });

    supervisor
        .send_message(HostMessage::Boot(BootPayload {
            firmware_dir: Some(fw_dir.to_string_lossy().into_owned()),
            config_path: None,
            no_config: None,
            nand_img: None,
            factory_archive: None,
            factory_config_dir: None,
            sd_img: None,
            sd_dir: None,
            sd_pack: None,
            no_sd: None,
            virtual_sim: Some(true),
            enable_net: Some(false),
            https_proxy: None,
            skip_boot_anim: Some(true),
            trace_mmio: None,
            slice_size: None,
            audio_sink: Some("protocol".to_string()),
            camera_mode: Some("external".to_string()),
            camera_device: None,
            soundfont: None,
        }))
        .await
        .expect("send boot");

    let mut saw_ready = false;
    let mut saw_idle_or_frame = false;
    let mut saw_device_state = false;
    let boot_deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(20);
    while tokio::time::Instant::now() < boot_deadline && !(saw_ready && saw_idle_or_frame && saw_device_state) {
        tokio::select! {
            Some(fr) = frame_rx.recv() => {
                assert!(fr.len() >= 9 + 240 * 320 * 3);
                let w = u16::from_be_bytes([fr[0], fr[1]]);
                let h = u16::from_be_bytes([fr[2], fr[3]]);
                assert_eq!((w, h), (240, 320));
                saw_idle_or_frame = true;
            }
            Some(ev) = ev_rx.recv() => {
                match ev.get("type").and_then(|v| v.as_str()) {
                    Some("ready") => saw_ready = true,
                    Some("device_state") => saw_device_state = true,
                    Some("error") => {
                        let code = ev.pointer("/data/code").and_then(|v| v.as_str()).unwrap_or("");
                        assert_ne!(code, "boot_failed", "boot failed: {ev}");
                    }
                    _ => {}
                }
            }
            _ = tokio::time::sleep(std::time::Duration::from_millis(100)) => {}
        }
    }
    assert!(saw_ready, "expected ready event");
    assert!(saw_idle_or_frame, "expected first 240x320 LCD frame");
    assert!(saw_device_state, "expected device_state event");

    // 等待到达待机或稳定运行，发送按键进入菜单并请求 PNG 截屏
    tokio::time::sleep(std::time::Duration::from_millis(600)).await;
    supervisor
        .send_message(HostMessage::Key(KeyPayload {
            code: "LSK".to_string(),
            down: true,
        }))
        .await
        .unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(120)).await;
    supervisor
        .send_message(HostMessage::Key(KeyPayload {
            code: "LSK".to_string(),
            down: false,
        }))
        .await
        .unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;

    supervisor
        .send_message(HostMessage::Screenshot(ScreenshotReqPayload {
            format: Some("png".to_string()),
        }))
        .await
        .unwrap();

    let mut saw_png_screenshot = false;
    let shot_deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
    while tokio::time::Instant::now() < shot_deadline {
        match tokio::time::timeout(std::time::Duration::from_millis(300), ev_rx.recv()).await {
            Ok(Some(ev)) => {
                if ev.get("type").and_then(|v| v.as_str()) == Some("screenshot_data") {
                    let fmt = ev.pointer("/data/fmt").and_then(|v| v.as_u64());
                    let arr = ev.pointer("/data/data").and_then(|v| v.as_array());
                    assert_eq!(fmt, Some(1));
                    let bytes: Vec<u8> = arr
                        .expect("screenshot data array")
                        .iter()
                        .map(|n| n.as_u64().unwrap_or(0) as u8)
                        .collect();
                    assert!(bytes.starts_with(&[137, 80, 78, 71]), "expected PNG signature");
                    saw_png_screenshot = true;
                    break;
                }
            }
            _ => continue,
        }
    }
    assert!(saw_png_screenshot, "expected PNG screenshot_data");

    let shutdown = supervisor.stop().await.expect("stop real firmware");
    assert!(shutdown.flushed);
    drop(supervisor);
    let _audio_count = tokio::time::timeout(std::time::Duration::from_secs(2), audio_task)
        .await
        .ok();
    let _ = std::fs::remove_dir_all(&tmp_data);
}
