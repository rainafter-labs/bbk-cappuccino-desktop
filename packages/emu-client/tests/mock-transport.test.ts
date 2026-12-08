import { describe, expect, it } from 'vitest';
import { decodeBridgeAudioPacket, MockTransport, type EmuEvent, type EmuFrameEvent } from '@/index';

describe('@bbk-cappuccino/emu-client MockTransport', () => {
  it('connects, boots, produces 240x320 RGB24 frames, echoes key presses, and shuts down cleanly', async () => {
    const transport = new MockTransport({ frameIntervalMs: 20 });
    const events: EmuEvent[] = [];
    const frames: EmuFrameEvent[] = [];

    const unsubEv = transport.onEvent((e) => events.push(e));
    const unsubFr = transport.onFrame((f) => frames.push(f));

    // 引导完成前发送按键必须显式产生 not_booted 错误事件
    await transport.sendKey('OK', true);
    expect(events.some((e) => e.type === 'error' && e.data.code === 'not_booted')).toBe(true);

    const ack = await transport.connect();
    expect(ack.protocol_version).toBe('1.0');

    await transport.boot({ audio_sink: 'protocol', camera_mode: 'external' });
    expect(events.some((e) => e.type === 'ready')).toBe(true);
    expect(frames.length).toBeGreaterThanOrEqual(1);
    const first = frames[0]!;
    expect(first.width).toBe(240);
    expect(first.height).toBe(320);
    expect(first.pixels.byteLength).toBe(240 * 320 * 3);

    const beforeKeyCount = frames.length;
    await transport.sendKey('5', true);
    expect(frames.length).toBeGreaterThan(beforeKeyCount);

    await transport.shutdown();
    expect(events.some((e) => e.type === 'shutdown_ack' && e.data.flushed)).toBe(true);

    unsubEv();
    unsubFr();
  });

  it('decodes both JSON control (0x00) and binary audio_load (0x01) packets from BridgeHub', () => {
    const jsonBytes = new TextEncoder().encode(
      JSON.stringify({ type: 'audio_play', ch: 2, id: 'abc', volume: 0.75, loops: 0, offsetMs: 120 }),
    );
    const ctrlPacket = new Uint8Array(1 + jsonBytes.byteLength);
    ctrlPacket[0] = 0x00;
    ctrlPacket.set(jsonBytes, 1);
    const decodedCtrl = decodeBridgeAudioPacket(ctrlPacket.buffer);
    expect(decodedCtrl).toEqual({
      type: 'audio_play',
      ch: 2,
      id: 'abc',
      volume: 0.75,
      loops: 0,
      offsetMs: 120,
    });

    const idBytes = new TextEncoder().encode('deadbeef');
    const wavBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
    const loadPacket = new Uint8Array(3 + idBytes.byteLength + 1 + wavBytes.byteLength);
    const view = new DataView(loadPacket.buffer);
    view.setUint8(0, 0x01);
    view.setUint16(1, idBytes.byteLength, false);
    loadPacket.set(idBytes, 3);
    view.setUint8(3 + idBytes.byteLength, 0);
    loadPacket.set(wavBytes, 4 + idBytes.byteLength);

    const decodedLoad = decodeBridgeAudioPacket(loadPacket.buffer);
    expect(decodedLoad).toMatchObject({
      type: 'audio_load',
      id: 'deadbeef',
      fmt: 0,
    });
    const payloadBytes = decodedLoad?.type === 'audio_load' ? Array.from(decodedLoad.audioBytes) : [];
    expect(payloadBytes).toEqual(Array.from(wavBytes));
  });
});
