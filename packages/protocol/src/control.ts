import { decode as msgpackDecode, encode as msgpackEncode } from '@msgpack/msgpack';
import { BINARY_KINDS, kindName, MAX_CONTROL_PAYLOAD_BYTES, type MsgKindValue, MSGPACK_MAX_DEPTH } from '@/constants';
import { ProtocolError, type RawFrame } from '@/types';
import { encodeFrame } from '@/wire';

/**
 * 递归校验控制面 MessagePack 对象嵌套深度与键类型，防止深度溢出攻击与非字符串键注入。
 */
function assertMsgPackDepthAndKeys(val: unknown, depth: number): void {
  if (depth > MSGPACK_MAX_DEPTH) {
    throw new ProtocolError(`MessagePack nesting depth exceeds ${MSGPACK_MAX_DEPTH}`);
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      assertMsgPackDepthAndKeys(item, depth + 1);
    }
    return;
  }
  if (val !== null && typeof val === 'object' && !(val instanceof Uint8Array)) {
    for (const [k, v] of Object.entries(val)) {
      if (typeof k !== 'string') {
        throw new ProtocolError('Control message keys must be strings');
      }
      assertMsgPackDepthAndKeys(v, depth + 1);
    }
  }
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    val !== null &&
    typeof val === 'object' &&
    !Array.isArray(val) &&
    !(val instanceof Uint8Array) &&
    !(val instanceof Map)
  );
}

/**
 * 编码宿主或 Sidecar 的控制面 MessagePack 消息并附带大端线帧头。
 */
export function encodeControl<T extends Record<string, unknown>>(kind: MsgKindValue, seq: number, body: T): Uint8Array {
  if (BINARY_KINDS.has(kind)) {
    throw new ProtocolError(`${kindName(kind)} is a binary payload message, not a control message`);
  }
  if (!isPlainObject(body)) {
    throw new ProtocolError('Control message body must be a plain object');
  }
  assertMsgPackDepthAndKeys(body, 1);
  const packed = msgpackEncode(body, { ignoreUndefined: true });
  if (packed.byteLength > MAX_CONTROL_PAYLOAD_BYTES) {
    throw new ProtocolError(`Control payload exceeds limit (${packed.byteLength} > ${MAX_CONTROL_PAYLOAD_BYTES})`);
  }
  return encodeFrame(kind, seq, packed);
}

/**
 * 解码控制面 MessagePack 线帧，禁用 Ext 类型并强制校验 1 MiB 负载上限及 32 层最大深度。
 * // Why: 与 Rust `msgpack_guard` 及上游 `mtk6235-sidecar` 共同筑牢反序列化边界，畸形负载显式报错拒绝。
 */
export function decodeControl<T extends Record<string, unknown> = Record<string, unknown>>(frame: RawFrame): T {
  if (BINARY_KINDS.has(frame.kind)) {
    throw new ProtocolError(`${kindName(frame.kind)} is a binary payload message, not a control message`);
  }
  if (frame.payload.byteLength > MAX_CONTROL_PAYLOAD_BYTES) {
    throw new ProtocolError(
      `Control payload exceeds limit (${frame.payload.byteLength} > ${MAX_CONTROL_PAYLOAD_BYTES})`,
    );
  }
  let obj: unknown;
  try {
    obj = msgpackDecode(frame.payload, {
      maxExtLength: 0,
      maxMapLength: 100_000,
      maxArrayLength: 100_000,
      maxStrLength: MAX_CONTROL_PAYLOAD_BYTES,
      maxBinLength: MAX_CONTROL_PAYLOAD_BYTES,
    });
  } catch (err) {
    throw new ProtocolError(
      `Invalid MessagePack control payload for ${kindName(frame.kind)}: ${(err as Error).message}`,
    );
  }
  if (!isPlainObject(obj)) {
    throw new ProtocolError(`Control message payload must decode to map, got ${typeof obj}`);
  }
  assertMsgPackDepthAndKeys(obj, 1);
  return obj as T;
}
