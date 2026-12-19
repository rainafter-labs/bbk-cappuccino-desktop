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

it.each([1, 3])('无损往返最大音频的所有分块 fmt=%i', (fmt) => {
  const total = 128 * 1024 * 1024;
  for (let offset = 0; offset < total; offset += step) {
    const input = chunk(total, offset, Math.min(step, total - offset));
    input.fmt = fmt;
    const output = decodeAudioLoad(decodeFrame(encodeAudioLoad(1, input)));
    expect(output.audio_id).toBe(id);
    expect(output.fmt).toBe(fmt);
    expect(Buffer.from(output.audio_bytes).equals(input.audio_bytes)).toBe(true);
  }
});

it.each([1, 3])('拒绝越界、错位和截断的分块 fmt=%i', (fmt) => {
  for (const bad of [chunk(134217729, 0, 1), chunk(20000000, 20000000, 1), chunk(20000000, 0, 1), chunk(0, 0, 0)]) {
    bad.fmt = fmt;
    expect(() => encodeAudioLoad(1, bad)).toThrow(ProtocolError);
    const payload = new Uint8Array(33 + bad.audio_bytes.length);
    payload[32] = fmt;
    payload.set(bad.audio_bytes, 33);
    expect(() => decodeAudioLoad({ kind: MsgKind.AUDIO_LOAD, seq: 1, payload })).toThrow(ProtocolError);
  }
});

it('直传单帧边界', () => {
  const bytes = new Uint8Array(MAX_AUDIO_PAYLOAD_BYTES - 33).fill(42);
  const input = { fmt: 2, audio_id: id, audio_bytes: bytes };
  const output = decodeAudioLoad(decodeFrame(encodeAudioLoad(1, input)));
  expect(Buffer.from(output.audio_bytes).equals(bytes)).toBe(true);
  for (const size of [0, bytes.length + 1]) {
    expect(() => encodeAudioLoad(1, { ...input, audio_bytes: new Uint8Array(size) })).toThrow(ProtocolError);
  }
});
