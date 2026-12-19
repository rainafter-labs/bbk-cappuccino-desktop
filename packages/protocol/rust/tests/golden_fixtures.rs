use std::fs;
use std::io::Cursor;
use std::path::PathBuf;

use bbk_protocol::{
    decode_frame, encode_frame, negotiate_version, read_frame_sync, satisfies_caret,
    AudioLoadPayload, FramePayload, HostMessage, MsgKind, ProtocolError, SidecarMessage,
    AUDIO_FMT_WAV, MAX_AUDIO_PAYLOAD_BYTES, MAX_CONTROL_PAYLOAD_BYTES, MAX_WIRE_LEN, MIN_FRAME_LEN,
    PIXEL_FMT_RGB24, PROTOCOL_MAJOR, PROTOCOL_MINOR, PROTOCOL_VERSION,
};
use bytes::Bytes;
use serde::Deserialize;
use sha2::{Digest, Sha256};

#[derive(Debug, Deserialize)]
struct FixtureManifest {
    protocol_version: String,
    fixtures: Vec<FixtureEntry>,
}

#[derive(Debug, Deserialize)]
struct FixtureEntry {
    filename: String,
    kind: u8,
    seq: u32,
    size: usize,
    sha256: String,
}

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../vendor/emulator/fixtures/v1")
}

#[test]
fn golden_v1_fixtures_roundtrip() {
    let dir = fixtures_dir();
    let manifest_path = dir.join("manifest.json");
    assert!(
        manifest_path.is_file(),
        "Missing vendored fixtures at {}. Run `pnpm run upstreams:fetch` first.",
        manifest_path.display()
    );

    let manifest_raw = fs::read_to_string(&manifest_path).expect("read manifest.json");
    let manifest: FixtureManifest =
        serde_json::from_str(&manifest_raw).expect("parse manifest.json");
    assert_eq!(manifest.protocol_version, PROTOCOL_VERSION);
    assert_eq!(manifest.fixtures.len(), 20);

    for entry in &manifest.fixtures {
        let raw = fs::read(dir.join(&entry.filename))
            .unwrap_or_else(|e| panic!("read {}: {e}", entry.filename));
        assert_eq!(
            raw.len(),
            entry.size,
            "size mismatch for {}",
            entry.filename
        );

        let actual_sha = hex::encode(Sha256::digest(&raw));
        assert_eq!(
            actual_sha, entry.sha256,
            "sha256 mismatch for {}",
            entry.filename
        );

        let frame =
            decode_frame(&raw).unwrap_or_else(|e| panic!("decode_frame {}: {e}", entry.filename));
        assert_eq!(
            frame.kind as u8, entry.kind,
            "kind mismatch for {}",
            entry.filename
        );
        assert_eq!(frame.seq, entry.seq, "seq mismatch for {}", entry.filename);

        if (frame.kind as u8) < 0x80 {
            let msg = HostMessage::decode(&frame)
                .unwrap_or_else(|e| panic!("HostMessage::decode {}: {e}", entry.filename));
            let reencoded = msg
                .encode(frame.seq)
                .unwrap_or_else(|e| panic!("HostMessage::encode {}: {e}", entry.filename));
            let frame2 = decode_frame(&reencoded).expect("re-decode frame");
            let msg2 = HostMessage::decode(&frame2).expect("re-decode host msg");
            assert_eq!(
                msg, msg2,
                "roundtrip struct mismatch for {}",
                entry.filename
            );
            if frame.kind.is_binary() {
                assert_eq!(
                    reencoded.as_ref(),
                    raw.as_slice(),
                    "binary byte-for-byte mismatch for {}",
                    entry.filename
                );
            }
        } else {
            let msg = SidecarMessage::decode(&frame)
                .unwrap_or_else(|e| panic!("SidecarMessage::decode {}: {e}", entry.filename));
            let reencoded = msg
                .encode(frame.seq)
                .unwrap_or_else(|e| panic!("SidecarMessage::encode {}: {e}", entry.filename));
            let frame2 = decode_frame(&reencoded).expect("re-decode frame");
            let msg2 = SidecarMessage::decode(&frame2).expect("re-decode sidecar msg");
            assert_eq!(
                msg, msg2,
                "roundtrip struct mismatch for {}",
                entry.filename
            );
            if frame.kind.is_binary() {
                assert_eq!(
                    reencoded.as_ref(),
                    raw.as_slice(),
                    "binary byte-for-byte mismatch for {}",
                    entry.filename
                );
            }
        }
    }
}

#[test]
fn boundaries_and_explicit_rejection() {
    // 1. 最大 240x320 RGB24 LCD 帧编码往返
    let pixels: Vec<u8> = (0..(240 * 320 * 3)).map(|i| (i % 251) as u8).collect();
    let frame_msg = SidecarMessage::Frame(FramePayload {
        width: 240,
        height: 320,
        roi_x: 0,
        roi_y: 0,
        fmt: PIXEL_FMT_RGB24,
        pixels: Bytes::from(pixels.clone()),
    });
    let encoded = frame_msg.encode(42).expect("encode max lcd frame");
    let raw = decode_frame(&encoded).expect("decode max lcd frame");
    match SidecarMessage::decode(&raw).expect("decode typed lcd frame") {
        SidecarMessage::Frame(fp) => assert_eq!(fp.pixels.as_ref(), pixels.as_slice()),
        other => panic!("unexpected variant: {other:?}"),
    }

    // 2. 恰好达到 16 MiB audio_load 上限（33 字节帧头 + 音频载荷）
    let max_audio_len = MAX_AUDIO_PAYLOAD_BYTES - 33;
    let audio_bytes = Bytes::from(vec![0x55u8; max_audio_len]);
    let audio_id = hex::encode(Sha256::digest(b"max-audio"));
    let aud_msg = SidecarMessage::AudioLoad(AudioLoadPayload {
        audio_id: audio_id.clone(),
        fmt: AUDIO_FMT_WAV,
        audio_bytes: audio_bytes.clone(),
    });
    let aud_wire = aud_msg.encode(7).expect("encode max audio_load");
    let aud_raw = decode_frame(&aud_wire).expect("decode max audio_load");
    assert_eq!(aud_raw.payload.len(), MAX_AUDIO_PAYLOAD_BYTES);
    assert_eq!(SidecarMessage::decode(&aud_raw).unwrap(), aud_msg);

    // 超出音频上限 1 字节时必须显式拒收
    let over_audio = SidecarMessage::AudioLoad(AudioLoadPayload {
        audio_id,
        fmt: AUDIO_FMT_WAV,
        audio_bytes: Bytes::from(vec![0u8; max_audio_len + 1]),
    });
    assert!(matches!(
        over_audio.encode(8),
        Err(ProtocolError::PayloadLimitExceeded { .. })
    ));

    // 超出控制面 1 MiB 上限
    let big_msg = SidecarMessage::Log(bbk_protocol::LogPayload {
        level: "info".to_string(),
        tag: None,
        message: "a".repeat(MAX_CONTROL_PAYLOAD_BYTES),
    });
    assert!(matches!(
        big_msg.encode(9),
        Err(ProtocolError::PayloadLimitExceeded { .. })
    ));

    // 未知消息类型码
    let mut bad_kind = Vec::new();
    bad_kind.extend_from_slice(&(MIN_FRAME_LEN as u32).to_be_bytes());
    bad_kind.push(0x7E);
    bad_kind.extend_from_slice(&1u32.to_be_bytes());
    assert!(matches!(
        decode_frame(&bad_kind),
        Err(ProtocolError::UnknownKind(0x7E))
    ));

    // 帧长度小于最小帧头（MIN_FRAME_LEN）
    let mut short_len = Vec::new();
    short_len.extend_from_slice(&((MIN_FRAME_LEN - 1) as u32).to_be_bytes());
    short_len.push(MsgKind::Ping as u8);
    short_len.extend_from_slice(&1u32.to_be_bytes());
    assert!(matches!(
        decode_frame(&short_len),
        Err(ProtocolError::WireFormat(_))
    ));

    // 流头部声称长度超过 MAX_WIRE_LEN
    let mut over_wire = Vec::new();
    over_wire.extend_from_slice(&((MAX_WIRE_LEN + 1) as u32).to_be_bytes());
    over_wire.extend_from_slice(&[0u8; 8]);
    let mut cur = Cursor::new(over_wire);
    assert!(matches!(
        read_frame_sync(&mut cur),
        Err(ProtocolError::WireFormat(_))
    ));

    // 控制面负载不是 Map（例如 MessagePack 数组 [1, 2]）时显式报错
    let non_map_wire = encode_frame(MsgKind::Ping, 1, &[0x92, 0x01, 0x02]).unwrap();
    let non_map_raw = decode_frame(&non_map_wire).unwrap();
    assert!(matches!(
        HostMessage::decode(&non_map_raw),
        Err(ProtocolError::MsgPack(_))
    ));

    // MessagePack 嵌套超过 32 层上限时显式报错
    let mut deep_bytes = Vec::new();
    // 构造 35 层嵌套数组 Map { "a": [[[...]]] }
    deep_bytes.push(0x81); // fixmap(1)
    deep_bytes.push(0xA1); // fixstr(1)
    deep_bytes.push(b'a');
    for _ in 0..35 {
        deep_bytes.push(0x91); // fixarray(1)
    }
    deep_bytes.push(0x01); // 叶子数值 1
    let deep_wire = encode_frame(MsgKind::Log, 2, &deep_bytes).unwrap();
    let deep_raw = decode_frame(&deep_wire).unwrap();
    assert!(matches!(
        SidecarMessage::decode(&deep_raw),
        Err(ProtocolError::MsgPack(_))
    ));
}

#[test]
fn version_negotiation_and_caret() {
    assert_eq!(
        negotiate_version("1.0", "1.999", PROTOCOL_MAJOR, PROTOCOL_MINOR).unwrap(),
        "1.0"
    );
    assert_eq!(negotiate_version("1.1", "1.9", 1, 2).unwrap(), "1.2");
    assert!(negotiate_version("1.2", "1.5", 1, 0).is_err());
    assert!(negotiate_version("2.0", "2.9", 1, 0).is_err());
    assert!(negotiate_version("0.1", "0.9", 1, 0).is_err());
    assert!(negotiate_version("1.5", "1.0", 1, 0).is_err());
    assert!(satisfies_caret("1.0", "^1.0").unwrap());
    assert!(satisfies_caret("1.4", "^1.0").unwrap());
    assert!(!satisfies_caret("2.0", "^1.0").unwrap());
}
