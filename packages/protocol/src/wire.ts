import {
  isValidMsgKind,
  kindName,
  MAX_WIRE_LEN,
  maxPayloadForKind,
  MIN_FRAME_LEN,
  type MsgKindValue,
} from '@/constants';
import { ProtocolError, type RawFrame } from '@/types';

/**
 * 按网络大端字节序打包单帧 `[u32 be wire_len][u8 kind][u32 be seq][payload]`。
 * // Why: 所有线帧头与像素尺寸统一采用网络大端序，并与 Rust `bbk-protocol` 共用同一份上限约束，超限立即抛出 `ProtocolError` 防止静默截断。
 */
export function encodeFrame(kind: MsgKindValue, seq: number, payload: Uint8Array): Uint8Array {
  if (!isValidMsgKind(kind)) {
    throw new ProtocolError(`Unknown protocol message kind: 0x${Number(kind).toString(16)}`);
  }
  if (!Number.isInteger(seq) || seq < 0 || seq > 0xffffffff) {
    throw new ProtocolError(`Sequence number out of u32 bounds: ${seq}`);
  }
  const limit = maxPayloadForKind(kind);
  if (payload.byteLength > limit) {
    throw new ProtocolError(`Payload for ${kindName(kind)} exceeds limit (${payload.byteLength} > ${limit} bytes)`);
  }
  const wireLen = MIN_FRAME_LEN + payload.byteLength;
  if (wireLen < MIN_FRAME_LEN || wireLen > MAX_WIRE_LEN) {
    throw new ProtocolError(`Wire frame length ${wireLen} out of bounds [${MIN_FRAME_LEN}, ${MAX_WIRE_LEN}]`);
  }
  const out = new Uint8Array(4 + wireLen);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(0, wireLen, false);
  view.setUint8(4, kind);
  view.setUint32(5, seq, false);
  out.set(payload, 9);
  return out;
}

/**
 * 解码完整单帧线帧缓冲并验证长度、消息类型及负载上限。
 */
export function decodeFrame(rawWire: Uint8Array): RawFrame {
  if (rawWire.byteLength < 4 + MIN_FRAME_LEN) {
    throw new ProtocolError(`Wire buffer too short (${rawWire.byteLength} < ${4 + MIN_FRAME_LEN} bytes)`);
  }
  const view = new DataView(rawWire.buffer, rawWire.byteOffset, rawWire.byteLength);
  const wireLen = view.getUint32(0, false);
  if (wireLen < MIN_FRAME_LEN || wireLen > MAX_WIRE_LEN) {
    throw new ProtocolError(`Frame length ${wireLen} out of bounds [${MIN_FRAME_LEN}, ${MAX_WIRE_LEN}]`);
  }
  const expectedTotal = 4 + wireLen;
  if (rawWire.byteLength !== expectedTotal) {
    throw new ProtocolError(`Wire buffer length mismatch (got ${rawWire.byteLength}, expected ${expectedTotal})`);
  }
  const kindRaw = view.getUint8(4);
  if (!isValidMsgKind(kindRaw)) {
    throw new ProtocolError(`Unknown protocol message kind: 0x${kindRaw.toString(16)}`);
  }
  const seq = view.getUint32(5, false);
  const payload = rawWire.subarray(9);
  const limit = maxPayloadForKind(kindRaw);
  if (payload.byteLength > limit) {
    throw new ProtocolError(`Payload for ${kindName(kindRaw)} exceeds limit (${payload.byteLength} > ${limit} bytes)`);
  }
  return {
    kind: kindRaw,
    seq,
    payload,
  };
}
