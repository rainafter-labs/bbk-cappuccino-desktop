//! 控制面 MessagePack 严格解码守卫：限制最大嵌套深度、校验 UTF-8 字符串键与负载大小上限。

use rmpv::Value;
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::io::Cursor;

use crate::{
    encode_frame, MsgKind, ProtocolError, RawFrame, MAX_CONTROL_PAYLOAD_BYTES, MSGPACK_MAX_DEPTH,
};

fn validate_value_tree(
    val: &Value,
    depth: usize,
    require_str_keys: bool,
) -> Result<(), ProtocolError> {
    if depth > MSGPACK_MAX_DEPTH {
        return Err(ProtocolError::MsgPack(format!(
            "MessagePack nesting depth exceeds {MSGPACK_MAX_DEPTH}"
        )));
    }
    match val {
        Value::Array(items) => {
            for item in items {
                validate_value_tree(item, depth + 1, require_str_keys)?;
            }
        }
        Value::Map(entries) => {
            for (k, v) in entries {
                if require_str_keys && !matches!(k, Value::String(_)) {
                    return Err(ProtocolError::MsgPack(
                        "Control message map keys must be UTF-8 strings".to_string(),
                    ));
                }
                validate_value_tree(k, depth + 1, require_str_keys)?;
                validate_value_tree(v, depth + 1, require_str_keys)?;
            }
        }
        _ => {}
    }
    Ok(())
}

/// 校验控制面 MessagePack 原始负载的字节长度、尾部无多余字节、根节点为 Map 及嵌套深度不超过 32 层。
/// // Why: 与 TS 端及 sidecar 协议层对称设防，防止超深嵌套或畸形载荷触发栈溢出或静默截断。
pub fn validate_control_msgpack(payload: &[u8]) -> Result<Value, ProtocolError> {
    if payload.len() > MAX_CONTROL_PAYLOAD_BYTES {
        return Err(ProtocolError::PayloadLimitExceeded {
            context: "control_msgpack",
            actual: payload.len(),
            limit: MAX_CONTROL_PAYLOAD_BYTES,
        });
    }
    let mut cursor = Cursor::new(payload);
    let value = rmpv::decode::read_value(&mut cursor)
        .map_err(|err| ProtocolError::MsgPack(format!("Failed to decode MessagePack: {err}")))?;
    if cursor.position() as usize != payload.len() {
        return Err(ProtocolError::MsgPack(format!(
            "Trailing bytes after MessagePack value ({} unread)",
            payload.len() - cursor.position() as usize
        )));
    }
    let Value::Map(_) = &value else {
        return Err(ProtocolError::MsgPack(
            "Control message payload must decode to a MessagePack map".to_string(),
        ));
    };
    validate_value_tree(&value, 1, true)?;
    Ok(value)
}

pub fn decode_control<T: DeserializeOwned>(frame: &RawFrame) -> Result<T, ProtocolError> {
    if frame.kind.is_binary() {
        return Err(ProtocolError::MsgPack(format!(
            "{} is a binary payload message, not a control message",
            frame.kind.name()
        )));
    }
    let _ = validate_control_msgpack(&frame.payload)?;
    rmp_serde::from_slice(&frame.payload).map_err(|err| {
        ProtocolError::MsgPack(format!(
            "Typed decode failed for {}: {err}",
            frame.kind.name()
        ))
    })
}

pub fn encode_control<T: Serialize>(
    kind: MsgKind,
    seq: u32,
    body: &T,
) -> Result<bytes::Bytes, ProtocolError> {
    if kind.is_binary() {
        return Err(ProtocolError::MsgPack(format!(
            "{} is a binary payload message, not a control message",
            kind.name()
        )));
    }
    let packed = rmp_serde::to_vec_named(body).map_err(|err| {
        ProtocolError::MsgPack(format!("Failed to encode {}: {err}", kind.name()))
    })?;
    let _ = validate_control_msgpack(&packed)?;
    encode_frame(kind, seq, &packed)
}
