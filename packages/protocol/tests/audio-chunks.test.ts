import { expect, it } from 'vitest';
import {
  decodeAudioLoad,
  decodeFrame,
  encodeAudioLoad,
  MAX_AUDIO_PAYLOAD_BYTES,
  MsgKind,
  ProtocolError,
} from '@/index';

const id = 'ab'.repeat(32);
const step = MAX_AUDIO_PAYLOAD_BYTES - 41;

function chunk(total: number, offset: number, size: number) {
  const bytes = new Uint8Array(8 + size);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, total);
  header.setUint32(4, offset);
  bytes.fill(87, 8);
  return { fmt: 1, audio_id: id, audio_bytes: bytes };
}

it('无损往返最大 WAV 的所有分块', () => {
  const total = 128 * 1024 * 1024;
  for (let offset = 0; offset < total; offset += step) {
    const input = chunk(total, offset, Math.min(step, total - offset));
    const output = decodeAudioLoad(decodeFrame(encodeAudioLoad(1, input)));
    expect(output.audio_id).toBe(id);
    expect(output.fmt).toBe(1);
    expect(Buffer.from(output.audio_bytes).equals(input.audio_bytes)).toBe(true);
  }
});

it('拒绝越界、错位和截断的分块', () => {
  for (const bad of [chunk(134217729, 0, 1), chunk(20000000, 20000000, 1), chunk(20000000, 0, 1), chunk(0, 0, 0)]) {
    expect(() => encodeAudioLoad(1, bad)).toThrow(ProtocolError);
    const payload = new Uint8Array(33 + bad.audio_bytes.length);
    payload[32] = 1;
    payload.set(bad.audio_bytes, 33);
    expect(() => decodeAudioLoad({ kind: MsgKind.AUDIO_LOAD, seq: 1, payload })).toThrow(ProtocolError);
  }
});
