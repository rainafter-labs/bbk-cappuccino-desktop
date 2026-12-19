// 线帧类型与负载边界常量（严格与 Rust bbk-protocol 及 sidecar 保持一致）
export const PROTOCOL_VERSION = '1.0' as const;
export const PROTOCOL_MAJOR = 1;
export const PROTOCOL_MINOR = 0;

export const MIN_FRAME_LEN = 5; // u8 kind + u32 seq
export const MAX_CONTROL_PAYLOAD_BYTES = 1_048_576; // 1 MiB
export const MAX_AUDIO_PAYLOAD_BYTES = 16_777_216; // 16 MiB (includes 33-byte header)
export const MAX_FRAME_PIXELS_BYTES = 240 * 320 * 4; // 307,200 B
export const MAX_CAMERA_PAYLOAD_BYTES = 1920 * 1080 * 3 + 5; // 6,220,805 B
export const MAX_SCREENSHOT_PAYLOAD_BYTES = 4_194_304; // 4 MiB
export const MAX_WIRE_LEN = 5 + MAX_AUDIO_PAYLOAD_BYTES + 1024; // 16,778,245 B
export const MSGPACK_MAX_DEPTH = 32;

export const LCD_HDR_SIZE = 9; // >HHHHB
export const CAM_HDR_SIZE = 5; // >HHB
export const SCREENSHOT_HDR_SIZE = 5; // >HHB
export const AUDIO_LOAD_HDR_SIZE = 33; // >32sB

export const PIXEL_FMT_RGB24 = 0;
export const PIXEL_FMT_RGB565 = 1;
export const SCREENSHOT_FMT_RGB24 = 0;
export const SCREENSHOT_FMT_PNG = 1;
export const AUDIO_FMT_WAV = 0;
export const AUDIO_FMT_WAV_CHUNK = 1;
export const AUDIO_FMT_ENCODED = 2;
export const AUDIO_FMT_ENCODED_CHUNK = 3;
export const MAX_WAV_BYTES = 128 * 1024 * 1024;
export const WAV_CHUNK_SIZE = MAX_AUDIO_PAYLOAD_BYTES - AUDIO_LOAD_HDR_SIZE - 8;

export const MsgKind = {
  // 宿主 -> Sidecar 下行控制/输入消息 (0x01 - 0x0C)
  HELLO: 0x01,
  BOOT: 0x02,
  KEY: 0x03,
  KEY_RELEASE_ALL: 0x04,
  RUN_CONTROL: 0x05,
  SD: 0x06,
  CAMERA_FRAME: 0x07,
  POWER_ENV: 0x08,
  SCREENSHOT: 0x09,
  SHUTDOWN: 0x0a,
  AUDIO_HAS_REPLY: 0x0b,
  PING: 0x0c,

  // Sidecar -> 宿主 上行状态/媒体消息 (0x81 - 0x97)
  HELLO_ACK: 0x81,
  READY: 0x82,
  STATS: 0x83,
  LOG: 0x84,
  ERROR: 0x85,
  FATAL: 0x86,
  MILESTONE: 0x87,
  FRAME: 0x88,
  CAMERA_REQUEST: 0x89,
  STORAGE: 0x8a,
  DEVICE_STATE: 0x8b,
  SCREENSHOT_DATA: 0x8c,
  PONG: 0x8d,
  SHUTDOWN_ACK: 0x8e,
  AUDIO_HAS: 0x90,
  AUDIO_LOAD: 0x91,
  AUDIO_PLAY: 0x92,
  AUDIO_PAUSE: 0x93,
  AUDIO_RESUME: 0x94,
  AUDIO_STOP: 0x95,
  AUDIO_VOLUME: 0x96,
  AUDIO_ROUTE: 0x97,
} as const;

export type MsgKindValue = (typeof MsgKind)[keyof typeof MsgKind];

export const BINARY_KINDS = new Set<MsgKindValue>([
  MsgKind.CAMERA_FRAME,
  MsgKind.FRAME,
  MsgKind.SCREENSHOT_DATA,
  MsgKind.AUDIO_LOAD,
]);

const VALID_KINDS = new Set<number>(Object.values(MsgKind));

export function isValidMsgKind(raw: number): raw is MsgKindValue {
  return VALID_KINDS.has(raw);
}

export function maxPayloadForKind(kind: MsgKindValue): number {
  switch (kind) {
    case MsgKind.FRAME:
      return LCD_HDR_SIZE + MAX_FRAME_PIXELS_BYTES;
    case MsgKind.CAMERA_FRAME:
      return MAX_CAMERA_PAYLOAD_BYTES;
    case MsgKind.SCREENSHOT_DATA:
      return MAX_SCREENSHOT_PAYLOAD_BYTES;
    case MsgKind.AUDIO_LOAD:
      return MAX_AUDIO_PAYLOAD_BYTES;
    default:
      return MAX_CONTROL_PAYLOAD_BYTES;
  }
}

export function kindName(kind: MsgKindValue): string {
  for (const [k, v] of Object.entries(MsgKind)) {
    if (v === kind) return k;
  }
  return `0x${kind.toString(16)}`;
}
