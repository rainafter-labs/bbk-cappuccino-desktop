import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUDIO_FMT_WAV,
  BINARY_KINDS,
  decodeAudioLoad,
  decodeCameraFrame,
  decodeControl,
  decodeFrame,
  decodeLcdFrame,
  encodeAudioLoad,
  encodeCameraFrame,
  encodeControl,
  encodeFrame,
  encodeLcdFrame,
  encodeScreenshotData,
  MAX_AUDIO_PAYLOAD_BYTES,
  MAX_CONTROL_PAYLOAD_BYTES,
  MIN_FRAME_LEN,
  MsgKind,
  type MsgKindValue,
  negotiateVersion,
  PIXEL_FMT_RGB24,
  PROTOCOL_VERSION,
  ProtocolError,
  type RawFrame,
  satisfiesCaret,
  SCREENSHOT_FMT_PNG,
} from '@/index';

const FIXTURES_DIR = path.resolve(import.meta.dirname, '../../../vendor/emulator/fixtures/v1');

interface FixtureEntry {
  filename: string;
  kind: number;
  seq: number;
  size: number;
  sha256: string;
}

function assertBinaryFixtureRoundtrip(frame: RawFrame, raw: Uint8Array): void {
  if (frame.kind === MsgKind.FRAME) {
    const decoded = decodeLcdFrame(frame);
    const reencoded = encodeLcdFrame(frame.seq, decoded);
    expect(Buffer.from(reencoded).equals(Buffer.from(raw))).toBe(true);
    return;
  }
  if (frame.kind === MsgKind.CAMERA_FRAME) {
    const decoded = decodeCameraFrame(frame);
    expect(decoded.width).toBe(160);
    expect(decoded.height).toBe(120);
    expect(decoded.rgb24.byteLength).toBe(160 * 120 * 3);
    const reencoded = encodeCameraFrame(frame.seq, decoded);
    expect(Buffer.from(reencoded).equals(Buffer.from(raw))).toBe(true);
    return;
  }
  if (frame.kind === MsgKind.AUDIO_LOAD) {
    const decoded = decodeAudioLoad(frame);
    const reencoded = encodeAudioLoad(frame.seq, decoded);
    expect(Buffer.from(reencoded).equals(Buffer.from(raw))).toBe(true);
  }
}

function assertFixtureRoundtrip(frame: RawFrame, raw: Uint8Array): void {
  if (BINARY_KINDS.has(frame.kind)) {
    assertBinaryFixtureRoundtrip(frame, raw);
    return;
  }
  const obj = decodeControl(frame);
  const reencoded = encodeControl(frame.kind, frame.seq, obj);
  const frame2 = decodeFrame(reencoded);
  expect(decodeControl(frame2)).toEqual(obj);
}

describe('@bbk-cappuccino/protocol v1 contract', () => {
  it('roundtrips all 20 golden fixtures with SHA-256 verification', () => {
    const manifestPath = path.join(FIXTURES_DIR, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      protocol_version: string;
      fixtures: FixtureEntry[];
    };
    expect(manifest.protocol_version).toBe(PROTOCOL_VERSION);
    expect(manifest.fixtures).toHaveLength(20);

    for (const entry of manifest.fixtures) {
      const raw = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, entry.filename)));
      expect(raw.byteLength).toBe(entry.size);
      const digest = crypto.createHash('sha256').update(raw).digest('hex');
      expect(digest).toBe(entry.sha256);

      const frame = decodeFrame(raw);
      expect(frame.kind).toBe(entry.kind);
      expect(frame.seq).toBe(entry.seq);

      assertFixtureRoundtrip(frame, raw);
    }
  });

  it('enforces max payload boundaries and rejects invalid frames explicitly', () => {
    const fullPixels = new Uint8Array(240 * 320 * 3);
    for (let i = 0; i < fullPixels.length; i++) fullPixels[i] = i % 251;
    const lcdWire = encodeLcdFrame(42, {
      width: 240,
      height: 320,
      roi_x: 0,
      roi_y: 0,
      fmt: PIXEL_FMT_RGB24,
      pixels: fullPixels,
    });
    const decodedLcd = decodeLcdFrame(decodeFrame(lcdWire));
    expect(decodedLcd.pixels.byteLength).toBe(230_400);

    // 恰好达到 16 MiB 音频载荷上限
    const maxAudio = new Uint8Array(MAX_AUDIO_PAYLOAD_BYTES - 33);
    const id = crypto.createHash('sha256').update('max').digest('hex');
    const audioWire = encodeAudioLoad(7, {
      audio_id: id,
      fmt: AUDIO_FMT_WAV,
      audio_bytes: maxAudio,
    });
    expect(decodeFrame(audioWire).payload.byteLength).toBe(MAX_AUDIO_PAYLOAD_BYTES);
    expect(Buffer.from(decodeAudioLoad(decodeFrame(audioWire)).audio_bytes).equals(maxAudio)).toBe(true);

    // 超出音频上限 1 字节时必须显式拒绝
    expect(() =>
      encodeAudioLoad(8, {
        audio_id: id,
        fmt: AUDIO_FMT_WAV,
        audio_bytes: new Uint8Array(MAX_AUDIO_PAYLOAD_BYTES - 32),
      }),
    ).toThrow(ProtocolError);

    // 超出控制面 1 MiB 负载上限
    expect(() =>
      encodeControl(MsgKind.LOG, 9, { level: 'info', message: 'a'.repeat(MAX_CONTROL_PAYLOAD_BYTES) }),
    ).toThrow(ProtocolError);

    // 未知消息类型码
    const badKind = new Uint8Array(9);
    new DataView(badKind.buffer).setUint32(0, MIN_FRAME_LEN, false);
    badKind[4] = 0x7e;
    new DataView(badKind.buffer).setUint32(5, 1, false);
    expect(() => decodeFrame(badKind)).toThrow(ProtocolError);

    // 非法截图格式枚举
    expect(() =>
      encodeScreenshotData(1, {
        width: 240,
        height: 320,
        fmt: SCREENSHOT_FMT_PNG + 10,
        data: new Uint8Array([1]),
      }),
    ).toThrow(ProtocolError);

    // 控制面负载解码结果不是 map（例如 [1, 2]）
    const nonMap = encodeFrame(MsgKind.PING, 1, new Uint8Array([0x92, 0x01, 0x02]));
    expect(() => decodeControl(decodeFrame(nonMap))).toThrow(ProtocolError);

    // MessagePack 嵌套超过 32 层上限
    let deep: unknown = 1;
    for (let i = 0; i < 35; i++) deep = [deep];
    expect(() => encodeControl(MsgKind.LOG, 2, { a: deep })).toThrow(ProtocolError);

    const k: MsgKindValue = MsgKind.HELLO;
    expect(k).toBe(1);
  });

  it('negotiates versions and checks caret constraints', () => {
    expect(negotiateVersion('1.0', '1.999', 1, 0)).toBe('1.0');
    expect(negotiateVersion('1.1', '1.9', 1, 2)).toBe('1.2');
    expect(() => negotiateVersion('1.2', '1.5', 1, 0)).toThrow(ProtocolError);
    expect(() => negotiateVersion('2.0', '2.9', 1, 0)).toThrow(ProtocolError);
    expect(() => negotiateVersion('1.5', '1.0', 1, 0)).toThrow(ProtocolError);
    expect(satisfiesCaret('1.0', '^1.0')).toBe(true);
    expect(satisfiesCaret('1.4', '^1.0')).toBe(true);
    expect(satisfiesCaret('2.0', '^1.0')).toBe(false);
  });
});
