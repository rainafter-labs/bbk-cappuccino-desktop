import { describe, expect, it } from 'vitest';
import { MockTransport, type EmuEvent, type EmuFrameEvent } from '@/index';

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
});
