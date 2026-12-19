import { expect, it } from 'vitest';
import { MAX_WAV_BYTES, ProtocolError, WAV_CHUNK_SIZE } from '@bbk-cappuccino/protocol';
import { AudioAssembler } from '@/audio-assembler';
import { decodeBridgeAudioPacket } from '@/tauri-transport';

function packet(total: number, offset: number, id = 'a'.repeat(64), fmt = 1) {
  const size = Math.min(WAV_CHUNK_SIZE, total - offset);
  const buf = new ArrayBuffer(76 + size);
  const view = new DataView(buf);
  view.setUint8(0, 1);
  view.setUint16(1, 64);
  new Uint8Array(buf, 3, 64).set(new TextEncoder().encode(id));
  view.setUint8(67, fmt);
  view.setUint32(68, total);
  view.setUint32(72, offset);
  new Uint8Array(buf, 76).fill(1 + offset / WAV_CHUNK_SIZE);
  return decodeBridgeAudioPacket(buf)!;
}

it.each([1, 3])('最大曲目仅在最后一块到达后交付一次 fmt=%i', (fmt) => {
  const assembler = new AudioAssembler();
  let offset = 0;
  for (; offset + WAV_CHUNK_SIZE < MAX_WAV_BYTES; offset += WAV_CHUNK_SIZE) {
    expect(assembler.accept(packet(MAX_WAV_BYTES, offset, undefined, fmt))).toBeNull();
  }
  const result = assembler.accept(packet(MAX_WAV_BYTES, offset, undefined, fmt));
  if (result?.type !== 'audio_load') throw new Error('缺少完整 WAV');
  expect(result.fmt).toBe(fmt - 1);
  expect(result.audioBytes.length).toBe(MAX_WAV_BYTES);
  for (let start = 0; start < MAX_WAV_BYTES; start += WAV_CHUNK_SIZE) {
    const part = result.audioBytes.subarray(start, start + WAV_CHUNK_SIZE);
    expect(Buffer.from(part).equals(Buffer.alloc(part.length, 1 + start / WAV_CHUNK_SIZE))).toBe(true);
  }
});

it('缺块、跨曲目和跨会话的续块无法进入缓存', () => {
  const assembler = new AudioAssembler();
  const total = WAV_CHUNK_SIZE + 32;
  const first = packet(total, 0);
  const last = packet(total, WAV_CHUNK_SIZE);
  expect(() => assembler.accept(last)).toThrow(ProtocolError);
  assembler.accept(first);
  expect(() => assembler.accept(packet(total, WAV_CHUNK_SIZE, undefined, 3))).toThrow(ProtocolError);
  assembler.accept(first);
  expect(() => assembler.accept(packet(total, WAV_CHUNK_SIZE, 'b'.repeat(64)))).toThrow(ProtocolError);
  assembler.accept(first);
  assembler.reset();
  expect(() => assembler.accept(last)).toThrow(ProtocolError);
  assembler.accept(first);
  expect(() =>
    assembler.accept({ type: 'audio_play', ch: 3, id: 'a'.repeat(64), loops: 0, volume: 1, offsetMs: 0 }),
  ).toThrow(ProtocolError);
  expect(assembler.accept(first)).toBeNull();
  expect(assembler.accept(last)?.type).toBe('audio_load');
});
