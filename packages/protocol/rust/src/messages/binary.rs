//! 二进制负载编解码与严格边界校验实现（大端序固定帧头 + 显式错误拒止）。

use bytes::{BufMut, Bytes, BytesMut};

use crate::messages::payloads::{
    AudioLoadPayload, CameraFramePayload, FramePayload, ScreenshotPayload,
};
use crate::{
    encode_frame, MsgKind, ProtocolError, RawFrame, AUDIO_FMT_ENCODED, AUDIO_FMT_ENCODED_CHUNK,
    AUDIO_FMT_WAV, AUDIO_FMT_WAV_CHUNK, AUDIO_LOAD_HDR_SIZE, CAM_HDR_SIZE, LCD_HDR_SIZE,
    MAX_AUDIO_PAYLOAD_BYTES, MAX_CAMERA_PAYLOAD_BYTES, MAX_FRAME_PIXELS_BYTES,
    MAX_SCREENSHOT_PAYLOAD_BYTES, MAX_WAV_BYTES, PIXEL_FMT_RGB24, PIXEL_FMT_RGB565,
    SCREENSHOT_FMT_PNG, SCREENSHOT_FMT_RGB24, SCREENSHOT_HDR_SIZE,
};

fn ensure_frame_kind(frame: &RawFrame, expected: MsgKind) -> Result<(), ProtocolError> {
    if frame.kind != expected {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Expected {}, got {}",
            expected.name(),
            frame.kind.name()
        )));
    }
    Ok(())
}

fn ensure_nonzero_dimensions(label: &str, width: u16, height: u16) -> Result<(), ProtocolError> {
    if width == 0 || height == 0 {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Invalid {label} dimensions: {width}x{height}"
        )));
    }
    Ok(())
}

fn ensure_exact_payload_len(
    label: &str,
    actual: usize,
    expected: usize,
) -> Result<(), ProtocolError> {
    if actual != expected {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "{label} payload size {actual} != expected {expected}"
        )));
    }
    Ok(())
}

fn ensure_payload_limit(
    context: &'static str,
    actual: usize,
    limit: usize,
) -> Result<(), ProtocolError> {
    if actual > limit {
        return Err(ProtocolError::PayloadLimitExceeded {
            context,
            actual,
            limit,
        });
    }
    Ok(())
}

fn lcd_bytes_per_pixel(fmt: u8) -> Result<usize, ProtocolError> {
    match fmt {
        PIXEL_FMT_RGB24 => Ok(3),
        PIXEL_FMT_RGB565 => Ok(2),
        other => Err(ProtocolError::InvalidBinaryPayload(format!(
            "Unsupported LCD pixel format: {other}"
        ))),
    }
}

/// 解析大端序 LCD 帧负载，严格核对像素格式与精确字节数。
pub fn decode_lcd_frame(frame: &RawFrame) -> Result<FramePayload, ProtocolError> {
    ensure_frame_kind(frame, MsgKind::Frame)?;
    if frame.payload.len() < LCD_HDR_SIZE {
        return Err(ProtocolError::InvalidBinaryPayload(
            "Truncated LCD frame header".to_string(),
        ));
    }
    let p = &frame.payload;
    let width = u16::from_be_bytes([p[0], p[1]]);
    let height = u16::from_be_bytes([p[2], p[3]]);
    let roi_x = u16::from_be_bytes([p[4], p[5]]);
    let roi_y = u16::from_be_bytes([p[6], p[7]]);
    let fmt = p[8];
    ensure_nonzero_dimensions("LCD", width, height)?;
    let bpp = lcd_bytes_per_pixel(fmt)?;
    let pixels = frame.payload.slice(LCD_HDR_SIZE..);
    let expected = (width as usize) * (height as usize) * bpp;
    ensure_exact_payload_len("LCD pixel", pixels.len(), expected)?;
    ensure_payload_limit("FRAME_PIXELS", expected, MAX_FRAME_PIXELS_BYTES)?;
    Ok(FramePayload {
        width,
        height,
        roi_x,
        roi_y,
        fmt,
        pixels,
    })
}

/// 编码 LCD 帧负载为完整协议线帧。
pub fn encode_lcd_frame(seq: u32, payload: &FramePayload) -> Result<Bytes, ProtocolError> {
    ensure_nonzero_dimensions("LCD", payload.width, payload.height)?;
    let bpp = lcd_bytes_per_pixel(payload.fmt)?;
    let expected = (payload.width as usize) * (payload.height as usize) * bpp;
    ensure_exact_payload_len("LCD pixel", payload.pixels.len(), expected)?;
    ensure_payload_limit("FRAME_PIXELS", expected, MAX_FRAME_PIXELS_BYTES)?;

    let mut buf = BytesMut::with_capacity(LCD_HDR_SIZE + payload.pixels.len());
    buf.put_u16(payload.width);
    buf.put_u16(payload.height);
    buf.put_u16(payload.roi_x);
    buf.put_u16(payload.roi_y);
    buf.put_u8(payload.fmt);
    buf.extend_from_slice(&payload.pixels);
    encode_frame(MsgKind::Frame, seq, &buf)
}

/// 解析大端序摄像头 RGB24 输入帧负载。
pub fn decode_camera_frame(frame: &RawFrame) -> Result<CameraFramePayload, ProtocolError> {
    ensure_frame_kind(frame, MsgKind::CameraFrame)?;
    if frame.payload.len() < CAM_HDR_SIZE {
        return Err(ProtocolError::InvalidBinaryPayload(
            "Truncated camera_frame header".to_string(),
        ));
    }
    let p = &frame.payload;
    let width = u16::from_be_bytes([p[0], p[1]]);
    let height = u16::from_be_bytes([p[2], p[3]]);
    let fmt = p[4];
    ensure_nonzero_dimensions("camera_frame", width, height)?;
    if fmt != PIXEL_FMT_RGB24 {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Invalid camera_frame header: {width}x{height} fmt={fmt}"
        )));
    }
    let rgb24 = frame.payload.slice(CAM_HDR_SIZE..);
    let expected = (width as usize) * (height as usize) * 3;
    ensure_exact_payload_len("Camera RGB24", rgb24.len(), expected)?;
    Ok(CameraFramePayload {
        width,
        height,
        fmt,
        rgb24,
    })
}

/// 编码摄像头 RGB24 输入帧并校验上限。
pub fn encode_camera_frame(seq: u32, payload: &CameraFramePayload) -> Result<Bytes, ProtocolError> {
    ensure_nonzero_dimensions("camera_frame", payload.width, payload.height)?;
    if payload.fmt != PIXEL_FMT_RGB24 {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Invalid camera_frame header: {}x{} fmt={}",
            payload.width, payload.height, payload.fmt
        )));
    }
    let expected = (payload.width as usize) * (payload.height as usize) * 3;
    ensure_exact_payload_len("Camera RGB24", payload.rgb24.len(), expected)?;
    let total = CAM_HDR_SIZE + payload.rgb24.len();
    ensure_payload_limit("CAMERA_FRAME", total, MAX_CAMERA_PAYLOAD_BYTES)?;

    let mut buf = BytesMut::with_capacity(total);
    buf.put_u16(payload.width);
    buf.put_u16(payload.height);
    buf.put_u8(payload.fmt);
    buf.extend_from_slice(&payload.rgb24);
    encode_frame(MsgKind::CameraFrame, seq, &buf)
}

fn validate_audio_bytes(fmt: u8, data: &[u8]) -> Result<(), ProtocolError> {
    if matches!(fmt, AUDIO_FMT_WAV | AUDIO_FMT_ENCODED) {
        return Ok(());
    }
    if !matches!(fmt, AUDIO_FMT_WAV_CHUNK | AUDIO_FMT_ENCODED_CHUNK) || data.len() <= 8 {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Unsupported or truncated audio_load format: {fmt}"
        )));
    }
    const INLINE: usize = MAX_AUDIO_PAYLOAD_BYTES - AUDIO_LOAD_HDR_SIZE;
    const STEP: usize = INLINE - 8;
    let total = u32::from_be_bytes(data[..4].try_into().unwrap()) as usize;
    let offset = u32::from_be_bytes(data[4..8].try_into().unwrap()) as usize;
    if total <= INLINE
        || total > MAX_WAV_BYTES
        || offset >= total
        || !offset.is_multiple_of(STEP)
        || data.len() - 8 != STEP.min(total - offset)
    {
        return Err(ProtocolError::InvalidBinaryPayload(
            "Invalid audio chunk bounds".to_string(),
        ));
    }
    Ok(())
}

/// 解析音频下发帧（32 字节 SHA-256 摘要 + 1 字节格式 + 音频字节）。
pub fn decode_audio_load(frame: &RawFrame) -> Result<AudioLoadPayload, ProtocolError> {
    ensure_frame_kind(frame, MsgKind::AudioLoad)?;
    if frame.payload.len() <= AUDIO_LOAD_HDR_SIZE {
        return Err(ProtocolError::InvalidBinaryPayload(
            "Truncated or empty audio_load payload".to_string(),
        ));
    }
    let digest = &frame.payload[..32];
    let fmt = frame.payload[32];
    validate_audio_bytes(fmt, &frame.payload[AUDIO_LOAD_HDR_SIZE..])?;
    Ok(AudioLoadPayload {
        audio_id: hex::encode(digest),
        fmt,
        audio_bytes: frame.payload.slice(AUDIO_LOAD_HDR_SIZE..),
    })
}

/// 编码音频下发帧并强制校验 64 位 Hex ID 及 16 MiB 上限。
pub fn encode_audio_load(seq: u32, payload: &AudioLoadPayload) -> Result<Bytes, ProtocolError> {
    validate_audio_bytes(payload.fmt, &payload.audio_bytes)?;
    let digest = hex::decode(&payload.audio_id).map_err(|_| {
        ProtocolError::InvalidBinaryPayload(format!(
            "audio_id must be 64-char hex SHA-256: {}",
            payload.audio_id
        ))
    })?;
    ensure_exact_payload_len("audio_id digest", digest.len(), 32)?;
    if payload.audio_bytes.is_empty() {
        return Err(ProtocolError::InvalidBinaryPayload(
            "audio_load payload cannot be empty".to_string(),
        ));
    }
    let total = AUDIO_LOAD_HDR_SIZE + payload.audio_bytes.len();
    ensure_payload_limit("AUDIO_LOAD", total, MAX_AUDIO_PAYLOAD_BYTES)?;

    let mut buf = BytesMut::with_capacity(total);
    buf.extend_from_slice(&digest);
    buf.put_u8(payload.fmt);
    buf.extend_from_slice(&payload.audio_bytes);
    encode_frame(MsgKind::AudioLoad, seq, &buf)
}

/// 解析截图二进制帧（支持 RGB24 或 PNG）。
pub fn decode_screenshot_data(frame: &RawFrame) -> Result<ScreenshotPayload, ProtocolError> {
    ensure_frame_kind(frame, MsgKind::ScreenshotData)?;
    if frame.payload.len() <= SCREENSHOT_HDR_SIZE {
        return Err(ProtocolError::InvalidBinaryPayload(
            "Truncated or empty screenshot_data payload".to_string(),
        ));
    }
    let p = &frame.payload;
    let width = u16::from_be_bytes([p[0], p[1]]);
    let height = u16::from_be_bytes([p[2], p[3]]);
    let fmt = p[4];
    ensure_nonzero_dimensions("screenshot", width, height)?;
    if fmt != SCREENSHOT_FMT_RGB24 && fmt != SCREENSHOT_FMT_PNG {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Invalid screenshot header: {width}x{height} fmt={fmt}"
        )));
    }
    let data = frame.payload.slice(SCREENSHOT_HDR_SIZE..);
    if fmt == SCREENSHOT_FMT_RGB24 {
        ensure_exact_payload_len(
            "RGB24 screenshot",
            data.len(),
            (width as usize) * (height as usize) * 3,
        )?;
    }
    Ok(ScreenshotPayload {
        width,
        height,
        fmt,
        data,
    })
}

/// 编码截图二进制帧并校验 4 MiB 上限。
pub fn encode_screenshot_data(
    seq: u32,
    payload: &ScreenshotPayload,
) -> Result<Bytes, ProtocolError> {
    ensure_nonzero_dimensions("screenshot", payload.width, payload.height)?;
    if payload.fmt != SCREENSHOT_FMT_RGB24 && payload.fmt != SCREENSHOT_FMT_PNG {
        return Err(ProtocolError::InvalidBinaryPayload(format!(
            "Invalid screenshot header: {}x{} fmt={}",
            payload.width, payload.height, payload.fmt
        )));
    }
    if payload.data.is_empty() {
        return Err(ProtocolError::InvalidBinaryPayload(
            "Screenshot payload cannot be empty".to_string(),
        ));
    }
    if payload.fmt == SCREENSHOT_FMT_RGB24 {
        ensure_exact_payload_len(
            "RGB24 screenshot",
            payload.data.len(),
            (payload.width as usize) * (payload.height as usize) * 3,
        )?;
    }
    let total = SCREENSHOT_HDR_SIZE + payload.data.len();
    ensure_payload_limit("SCREENSHOT_DATA", total, MAX_SCREENSHOT_PAYLOAD_BYTES)?;

    let mut buf = BytesMut::with_capacity(total);
    buf.put_u16(payload.width);
    buf.put_u16(payload.height);
    buf.put_u8(payload.fmt);
    buf.extend_from_slice(&payload.data);
    encode_frame(MsgKind::ScreenshotData, seq, &buf)
}
