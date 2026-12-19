import {
  AUDIO_FMT_WAV,
  AUDIO_FMT_ENCODED,
  AUDIO_FMT_ENCODED_CHUNK,
  AUDIO_FMT_WAV_CHUNK,
  AUDIO_LOAD_HDR_SIZE,
  CAM_HDR_SIZE,
  kindName,
  LCD_HDR_SIZE,
  MAX_AUDIO_PAYLOAD_BYTES,
  MAX_CAMERA_PAYLOAD_BYTES,
  MAX_FRAME_PIXELS_BYTES,
  MAX_SCREENSHOT_PAYLOAD_BYTES,
  MAX_WAV_BYTES,
  MsgKind,
  type MsgKindValue,
  PIXEL_FMT_RGB24,
  PIXEL_FMT_RGB565,
  SCREENSHOT_FMT_PNG,
  SCREENSHOT_FMT_RGB24,
  SCREENSHOT_HDR_SIZE,
  WAV_CHUNK_SIZE,
} from '@/constants';
import {
  type AudioLoadPayload,
  type CameraFramePayload,
  type FramePayload,
  ProtocolError,
  type RawFrame,
  type ScreenshotPayload,
} from '@/types';
import { encodeFrame } from '@/wire';

function assertFrameKind(frame: RawFrame, expected: MsgKindValue): void {
  if (frame.kind !== expected) {
    throw new ProtocolError(`Expected ${kindName(expected)} kind, got ${kindName(frame.kind)}`);
  }
}

function assertDimensions(label: string, width: number, height: number): void {
  if (width <= 0 || width > 0xffff || height <= 0 || height > 0xffff) {
    throw new ProtocolError(`Invalid ${label} dimensions: ${width}x${height}`);
  }
}

function createPayloadView(frame: RawFrame, minLen: number, label: string): DataView {
  if (frame.payload.byteLength < minLen) {
    throw new ProtocolError(`Truncated ${label} header`);
  }
  return new DataView(frame.payload.buffer, frame.payload.byteOffset, frame.payload.byteLength);
}

function lcdBytesPerPixel(fmt: number): number {
  if (fmt === PIXEL_FMT_RGB24) return 3;
  if (fmt === PIXEL_FMT_RGB565) return 2;
  throw new ProtocolError(`Unsupported LCD pixel format: ${fmt}`);
}

function hexToBytes32(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new ProtocolError(`audio_id must be 64-char hex SHA-256: ${hex}`);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytes32ToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

/** 编码大端序 LCD 帧负载为完整线帧 */
export function encodeLcdFrame(seq: number, payload: FramePayload): Uint8Array {
  const { width, height, roi_x, roi_y, fmt, pixels } = payload;
  assertDimensions('LCD frame', width, height);
  const bpp = lcdBytesPerPixel(fmt);
  const expected = width * height * bpp;
  if (pixels.byteLength !== expected || expected > MAX_FRAME_PIXELS_BYTES) {
    throw new ProtocolError(
      `LCD pixel buffer length ${pixels.byteLength} != expected ${expected} (limit ${MAX_FRAME_PIXELS_BYTES})`,
    );
  }
  const buf = new Uint8Array(LCD_HDR_SIZE + pixels.byteLength);
  const view = new DataView(buf.buffer);
  view.setUint16(0, width, false);
  view.setUint16(2, height, false);
  view.setUint16(4, roi_x, false);
  view.setUint16(6, roi_y, false);
  view.setUint8(8, fmt);
  buf.set(pixels, LCD_HDR_SIZE);
  return encodeFrame(MsgKind.FRAME, seq, buf);
}

/** 解码大端序 LCD 帧负载并校验像素字节数 */
export function decodeLcdFrame(frame: RawFrame): FramePayload {
  assertFrameKind(frame, MsgKind.FRAME);
  const view = createPayloadView(frame, LCD_HDR_SIZE, 'LCD frame');
  const width = view.getUint16(0, false);
  const height = view.getUint16(2, false);
  const roi_x = view.getUint16(4, false);
  const roi_y = view.getUint16(6, false);
  const fmt = view.getUint8(8);
  assertDimensions('LCD', width, height);
  const bpp = lcdBytesPerPixel(fmt);
  const pixels = frame.payload.subarray(LCD_HDR_SIZE);
  const expected = width * height * bpp;
  if (pixels.byteLength !== expected || expected > MAX_FRAME_PIXELS_BYTES) {
    throw new ProtocolError(`LCD pixel payload size ${pixels.byteLength} != expected ${expected}`);
  }
  return { width, height, roi_x, roi_y, fmt, pixels };
}

/** 编码大端序摄像头 RGB24 输入帧 */
export function encodeCameraFrame(seq: number, payload: CameraFramePayload): Uint8Array {
  const { width, height, fmt, rgb24 } = payload;
  assertDimensions('camera_frame', width, height);
  if (fmt !== PIXEL_FMT_RGB24) {
    throw new ProtocolError(`Invalid camera_frame header: ${width}x${height} fmt=${fmt}`);
  }
  const expected = width * height * 3;
  if (rgb24.byteLength !== expected) {
    throw new ProtocolError(`Camera RGB24 payload length ${rgb24.byteLength} != expected ${expected}`);
  }
  if (CAM_HDR_SIZE + rgb24.byteLength > MAX_CAMERA_PAYLOAD_BYTES) {
    throw new ProtocolError(`Camera frame exceeds limit (${CAM_HDR_SIZE + rgb24.byteLength})`);
  }
  const buf = new Uint8Array(CAM_HDR_SIZE + rgb24.byteLength);
  const view = new DataView(buf.buffer);
  view.setUint16(0, width, false);
  view.setUint16(2, height, false);
  view.setUint8(4, fmt);
  buf.set(rgb24, CAM_HDR_SIZE);
  return encodeFrame(MsgKind.CAMERA_FRAME, seq, buf);
}

/** 解码大端序摄像头 RGB24 输入帧 */
export function decodeCameraFrame(frame: RawFrame): CameraFramePayload {
  assertFrameKind(frame, MsgKind.CAMERA_FRAME);
  const view = createPayloadView(frame, CAM_HDR_SIZE, 'camera_frame');
  const width = view.getUint16(0, false);
  const height = view.getUint16(2, false);
  const fmt = view.getUint8(4);
  assertDimensions('camera_frame', width, height);
  if (fmt !== PIXEL_FMT_RGB24) {
    throw new ProtocolError(`Invalid camera_frame header: ${width}x${height} fmt=${fmt}`);
  }
  const rgb24 = frame.payload.subarray(CAM_HDR_SIZE);
  const expected = width * height * 3;
  if (rgb24.byteLength !== expected) {
    throw new ProtocolError(`Camera RGB24 payload size ${rgb24.byteLength} != expected ${expected}`);
  }
  return { width, height, fmt, rgb24 };
}

export function parseAudioBytes(fmt: number, bytes: Uint8Array) {
  if (fmt === AUDIO_FMT_WAV || fmt === AUDIO_FMT_ENCODED) return null;
  if ((fmt !== AUDIO_FMT_WAV_CHUNK && fmt !== AUDIO_FMT_ENCODED_CHUNK) || bytes.length <= 8) {
    throw new ProtocolError(`Unsupported or truncated audio_load format: ${fmt}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = view.getUint32(0);
  const offset = view.getUint32(4);
  if (
    total <= MAX_AUDIO_PAYLOAD_BYTES - AUDIO_LOAD_HDR_SIZE ||
    total > MAX_WAV_BYTES ||
    offset >= total ||
    offset % WAV_CHUNK_SIZE !== 0 ||
    bytes.length - 8 !== Math.min(WAV_CHUNK_SIZE, total - offset)
  ) {
    throw new ProtocolError('Invalid audio chunk bounds');
  }
  return {
    total,
    offset,
    data: bytes.subarray(8),
    fmt: fmt === AUDIO_FMT_WAV_CHUNK ? AUDIO_FMT_WAV : AUDIO_FMT_ENCODED,
  };
}

/** 编码 AUDIO_LOAD 二进制帧（32 字节 SHA-256 摘要 + 格式字节 + 音频数据） */
export function encodeAudioLoad(seq: number, payload: AudioLoadPayload): Uint8Array {
  parseAudioBytes(payload.fmt, payload.audio_bytes);
  const digest = hexToBytes32(payload.audio_id);
  if (payload.audio_bytes.byteLength === 0) {
    throw new ProtocolError('audio_load payload cannot be empty');
  }
  const total = AUDIO_LOAD_HDR_SIZE + payload.audio_bytes.byteLength;
  if (total > MAX_AUDIO_PAYLOAD_BYTES) {
    throw new ProtocolError(`audio_load exceeds limit (${total} > ${MAX_AUDIO_PAYLOAD_BYTES})`);
  }
  const buf = new Uint8Array(total);
  buf.set(digest, 0);
  buf[32] = payload.fmt;
  buf.set(payload.audio_bytes, AUDIO_LOAD_HDR_SIZE);
  return encodeFrame(MsgKind.AUDIO_LOAD, seq, buf);
}

/** 解码 AUDIO_LOAD 二进制帧 */
export function decodeAudioLoad(frame: RawFrame): AudioLoadPayload {
  assertFrameKind(frame, MsgKind.AUDIO_LOAD);
  const view = createPayloadView(frame, AUDIO_LOAD_HDR_SIZE + 1, 'audio_load');
  const digest = frame.payload.subarray(0, 32);
  const fmt = view.getUint8(32);
  parseAudioBytes(fmt, frame.payload.subarray(AUDIO_LOAD_HDR_SIZE));
  return {
    audio_id: bytes32ToHex(digest),
    fmt,
    audio_bytes: frame.payload.subarray(AUDIO_LOAD_HDR_SIZE),
  };
}

/** 编码截图二进制返回帧（支持 RGB24 或 PNG） */
export function encodeScreenshotData(seq: number, payload: ScreenshotPayload): Uint8Array {
  const { width, height, fmt, data } = payload;
  assertDimensions('screenshot', width, height);
  if (fmt !== SCREENSHOT_FMT_RGB24 && fmt !== SCREENSHOT_FMT_PNG) {
    throw new ProtocolError(`Invalid screenshot header: ${width}x${height} fmt=${fmt}`);
  }
  if (data.byteLength === 0) {
    throw new ProtocolError('Screenshot payload cannot be empty');
  }
  if (fmt === SCREENSHOT_FMT_RGB24 && data.byteLength !== width * height * 3) {
    throw new ProtocolError(`RGB24 screenshot length ${data.byteLength} != ${width * height * 3}`);
  }
  const total = SCREENSHOT_HDR_SIZE + data.byteLength;
  if (total > MAX_SCREENSHOT_PAYLOAD_BYTES) {
    throw new ProtocolError(`Screenshot exceeds limit (${total} > ${MAX_SCREENSHOT_PAYLOAD_BYTES})`);
  }
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  view.setUint16(0, width, false);
  view.setUint16(2, height, false);
  view.setUint8(4, fmt);
  buf.set(data, SCREENSHOT_HDR_SIZE);
  return encodeFrame(MsgKind.SCREENSHOT_DATA, seq, buf);
}

/** 解码截图二进制返回帧 */
export function decodeScreenshotData(frame: RawFrame): ScreenshotPayload {
  assertFrameKind(frame, MsgKind.SCREENSHOT_DATA);
  const view = createPayloadView(frame, SCREENSHOT_HDR_SIZE + 1, 'screenshot_data');
  const width = view.getUint16(0, false);
  const height = view.getUint16(2, false);
  const fmt = view.getUint8(4);
  assertDimensions('screenshot', width, height);
  if (fmt !== SCREENSHOT_FMT_RGB24 && fmt !== SCREENSHOT_FMT_PNG) {
    throw new ProtocolError(`Invalid screenshot header: ${width}x${height} fmt=${fmt}`);
  }
  const data = frame.payload.subarray(SCREENSHOT_HDR_SIZE);
  if (fmt === SCREENSHOT_FMT_RGB24 && data.byteLength !== width * height * 3) {
    throw new ProtocolError(`RGB24 screenshot size ${data.byteLength} != ${width * height * 3}`);
  }
  return { width, height, fmt, data };
}
