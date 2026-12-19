use bbk_protocol::{
    decode_frame, encode_frame, AudioLoadPayload, MsgKind, SidecarMessage, MAX_AUDIO_PAYLOAD_BYTES,
};
use bytes::Bytes;

fn chunk(fmt: u8, total: u32, offset: u32, size: usize) -> SidecarMessage {
    let mut data = total.to_be_bytes().to_vec();
    data.extend_from_slice(&offset.to_be_bytes());
    data.resize(8 + size, 0x57);
    SidecarMessage::AudioLoad(AudioLoadPayload {
        audio_id: "ab".repeat(32),
        fmt,
        audio_bytes: Bytes::from(data),
    })
}

#[test]
fn max_audio_roundtrip() {
    let total = 128 * 1024 * 1024;
    let step = MAX_AUDIO_PAYLOAD_BYTES - 41;
    for fmt in [1, 3] {
        for offset in (0..total).step_by(step) {
            let msg = chunk(fmt, total as u32, offset as u32, step.min(total - offset));
            let frame = decode_frame(&msg.encode(1).unwrap()).unwrap();
            assert_eq!(SidecarMessage::decode(&frame).unwrap(), msg);
        }
    }
    let inline = chunk(2, 0, 0, step);
    let frame = decode_frame(&inline.encode(1).unwrap()).unwrap();
    assert_eq!(SidecarMessage::decode(&frame).unwrap(), inline);
    assert!(chunk(2, 0, 0, step + 1).encode(1).is_err());
}

#[test]
fn reject_malformed_chunks() {
    for fmt in [1, 3] {
        for msg in [
            chunk(fmt, 134217729, 0, 1),
            chunk(fmt, 20000000, 20000000, 1),
            chunk(fmt, 20000000, 0, 1),
            chunk(fmt, 0, 0, 0),
        ] {
            assert!(msg.encode(1).is_err());
            let SidecarMessage::AudioLoad(p) = msg else {
                unreachable!()
            };
            let mut raw = vec![0; 32];
            raw.push(p.fmt);
            raw.extend_from_slice(&p.audio_bytes);
            let frame = decode_frame(&encode_frame(MsgKind::AudioLoad, 1, &raw).unwrap()).unwrap();
            assert!(SidecarMessage::decode(&frame).is_err());
        }
    }
}
