//! 协议线帧长度前缀与 sync/async I/O 编解码（严格执行大端字节序与长度上限）。

use bytes::{BufMut, Bytes, BytesMut};
use std::io::{Read, Write};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::{MsgKind, ProtocolError, MAX_WIRE_LEN, MIN_FRAME_LEN};

/// 校验通过的原始协议帧
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawFrame {
    pub kind: MsgKind,
    pub seq: u32,
    pub payload: Bytes,
}

fn validate_wire_len(wire_len: usize) -> Result<(), ProtocolError> {
    if !(MIN_FRAME_LEN..=MAX_WIRE_LEN).contains(&wire_len) {
        return Err(ProtocolError::WireFormat(format!(
            "Frame length {wire_len} out of bounds [{MIN_FRAME_LEN}, {MAX_WIRE_LEN}]"
        )));
    }
    Ok(())
}

/// 将类型、序号和负载编码为 `[u32 be wire_len][u8 kind][u32 be seq][payload]`
pub fn encode_frame(kind: MsgKind, seq: u32, payload: &[u8]) -> Result<Bytes, ProtocolError> {
    let limit = kind.max_payload_bytes();
    if payload.len() > limit {
        return Err(ProtocolError::PayloadLimitExceeded {
            context: kind.name(),
            actual: payload.len(),
            limit,
        });
    }
    let wire_len = MIN_FRAME_LEN + payload.len();
    if !(MIN_FRAME_LEN..=MAX_WIRE_LEN).contains(&wire_len) {
        return Err(ProtocolError::PayloadLimitExceeded {
            context: "wire_len",
            actual: wire_len,
            limit: MAX_WIRE_LEN,
        });
    }
    let mut buf = BytesMut::with_capacity(4 + wire_len);
    buf.put_u32(wire_len as u32);
    buf.put_u8(kind as u8);
    buf.put_u32(seq);
    buf.extend_from_slice(payload);
    Ok(buf.freeze())
}

/// 从完整字节切片解码单帧，精确核对长度前缀与单帧字节总数一致
pub fn decode_frame(raw_wire: &[u8]) -> Result<RawFrame, ProtocolError> {
    if raw_wire.len() < 4 + MIN_FRAME_LEN {
        return Err(ProtocolError::WireFormat(format!(
            "Wire buffer too short ({} < {} bytes)",
            raw_wire.len(),
            4 + MIN_FRAME_LEN
        )));
    }
    let wire_len =
        u32::from_be_bytes([raw_wire[0], raw_wire[1], raw_wire[2], raw_wire[3]]) as usize;
    validate_wire_len(wire_len)?;
    let expected_total = 4 + wire_len;
    if raw_wire.len() != expected_total {
        return Err(ProtocolError::WireFormat(format!(
            "Wire buffer length mismatch (got {}, expected {expected_total})",
            raw_wire.len()
        )));
    }
    validate_body(&raw_wire[4..])
}

fn validate_body(body: &[u8]) -> Result<RawFrame, ProtocolError> {
    if body.len() < MIN_FRAME_LEN {
        return Err(ProtocolError::WireFormat(format!(
            "Frame body shorter than MIN_FRAME_LEN ({} < {MIN_FRAME_LEN})",
            body.len()
        )));
    }
    let kind = MsgKind::try_from(body[0])?;
    let seq = u32::from_be_bytes([body[1], body[2], body[3], body[4]]);
    let payload = &body[5..];
    let limit = kind.max_payload_bytes();
    if payload.len() > limit {
        return Err(ProtocolError::PayloadLimitExceeded {
            context: kind.name(),
            actual: payload.len(),
            limit,
        });
    }
    Ok(RawFrame {
        kind,
        seq,
        payload: Bytes::copy_from_slice(payload),
    })
}

/// 从同步可读流读取下一帧，正常 EOF 返回 `Ok(None)`，半包截断则显式报错
pub fn read_frame_sync<R: Read>(reader: &mut R) -> Result<Option<RawFrame>, ProtocolError> {
    let mut hdr = [0u8; 4];
    let mut read_so_far = 0usize;
    while read_so_far < 4 {
        let n = reader.read(&mut hdr[read_so_far..])?;
        if n == 0 {
            if read_so_far == 0 {
                return Ok(None);
            }
            return Err(ProtocolError::WireFormat(format!(
                "Truncated 4-byte frame length header ({read_so_far} bytes)"
            )));
        }
        read_so_far += n;
    }
    let wire_len = u32::from_be_bytes(hdr) as usize;
    validate_wire_len(wire_len)?;
    let mut body = vec![0u8; wire_len];
    reader.read_exact(&mut body).map_err(|err| {
        if err.kind() == std::io::ErrorKind::UnexpectedEof {
            ProtocolError::WireFormat(format!("Truncated frame body (expected {wire_len} bytes)"))
        } else {
            ProtocolError::Io(err)
        }
    })?;
    Ok(Some(validate_body(&body)?))
}

/// 向同步可写流写入完整线帧并立即 flush
pub fn write_frame_sync<W: Write>(writer: &mut W, wire: &[u8]) -> Result<(), ProtocolError> {
    writer.write_all(wire)?;
    writer.flush()?;
    Ok(())
}

/// 从异步可读流读取下一帧，正常 EOF 返回 `Ok(None)`，半包截断则显式报错
pub async fn read_frame_async<R: AsyncRead + Unpin>(
    reader: &mut R,
) -> Result<Option<RawFrame>, ProtocolError> {
    let mut hdr = [0u8; 4];
    let mut read_so_far = 0usize;
    while read_so_far < 4 {
        let n = reader.read(&mut hdr[read_so_far..]).await?;
        if n == 0 {
            if read_so_far == 0 {
                return Ok(None);
            }
            return Err(ProtocolError::WireFormat(format!(
                "Truncated 4-byte frame length header ({read_so_far} bytes)"
            )));
        }
        read_so_far += n;
    }
    let wire_len = u32::from_be_bytes(hdr) as usize;
    validate_wire_len(wire_len)?;
    let mut body = vec![0u8; wire_len];
    reader.read_exact(&mut body).await.map_err(|err| {
        if err.kind() == std::io::ErrorKind::UnexpectedEof {
            ProtocolError::WireFormat(format!("Truncated frame body (expected {wire_len} bytes)"))
        } else {
            ProtocolError::Io(err)
        }
    })?;
    Ok(Some(validate_body(&body)?))
}

/// 向异步可写流写入完整线帧并立即 flush
pub async fn write_frame_async<W: AsyncWrite + Unpin>(
    writer: &mut W,
    wire: &[u8],
) -> Result<(), ProtocolError> {
    writer.write_all(wire).await?;
    writer.flush().await?;
    Ok(())
}
