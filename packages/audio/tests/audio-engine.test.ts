import { describe, expect, it } from 'vitest';
import {
  AudioBufferCache,
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioNodeLike,
  type GainNodeLike,
  WebAudioEngine,
  normalizeStreamingWav,
} from '@/index';

class MockAudioNode implements AudioNodeLike {
  connectedTo: AudioNodeLike | null = null;
  connect(destination: AudioNodeLike): AudioNodeLike {
    this.connectedTo = destination;
    return destination;
  }
  disconnect(): void {
    this.connectedTo = null;
  }
}

class MockGainNode extends MockAudioNode implements GainNodeLike {
  gain = { value: 1 };
}

class MockSourceNode extends MockAudioNode implements AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  onended: (() => void) | null = null;
  startedAt?: number;
  stopped = false;
  start(_when?: number, offset?: number): void {
    this.startedAt = offset ?? 0;
  }
  stop(): void {
    this.stopped = true;
  }
}

class MockAudioContext implements AudioContextLike {
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 0;
  destination: AudioNodeLike = new MockAudioNode();
  sources: MockSourceNode[] = [];
  masterGains: MockGainNode[] = [];
  decodedCalls = 0;

  async resume(): Promise<void> {
    this.state = 'running';
  }
  async close(): Promise<void> {
    this.state = 'closed';
  }
  createGain(): GainNodeLike {
    const g = new MockGainNode();
    this.masterGains.push(g);
    return g;
  }
  createBufferSource(): AudioBufferSourceNodeLike {
    const s = new MockSourceNode();
    this.sources.push(s);
    return s;
  }
  async decodeAudioData(): Promise<AudioBufferLike> {
    this.decodedCalls += 1;
    return {
      duration: 10,
      length: 44100 * 10,
      numberOfChannels: 2,
      sampleRate: 44100,
    };
  }
}

describe('@bbk-cappuccino/audio', () => {
  it.each([true, false])('冷启动时解码完成后才回复直传结果，成功=%s', async (success) => {
    const ctx = new MockAudioContext();
    let finish!: () => void;
    ctx.decodeAudioData = () =>
      new Promise((resolve, reject) => {
        finish = () =>
          success
            ? resolve({ duration: 1, length: 44100, numberOfChannels: 2, sampleRate: 44100 })
            : reject(new Error('unsupported'));
      });
    const engine = new WebAudioEngine({ contextFactory: () => ctx });
    const replies: boolean[] = [];
    const reply = (_id: string, has: boolean) => {
      replies.push(has);
    };
    const load = engine.handleCommand(
      { type: 'audio_load', fmt: 2, id: 'song', audioBytes: new Uint8Array([1, 2]) },
      reply,
    );
    const query = engine.handleCommand({ type: 'audio_has', id: 'song' }, reply);
    expect(replies).toEqual([]);
    finish();
    await Promise.all([load, query]);
    expect(replies).toEqual([success]);
    expect(ctx.sources).toHaveLength(0);
    await engine.unlock();
    await engine.handleCommand({ type: 'audio_play', ch: 3, id: 'song', volume: 1, offsetMs: 0, loops: 0 }, reply);
    expect(ctx.sources).toHaveLength(Number(success));
    await engine.dispose();
  });

  it('evicts oldest entries in AudioBufferCache by entry count and byte limits', () => {
    const cache = new AudioBufferCache(2, 1024);
    const buf: AudioBufferLike = { duration: 1, length: 10, numberOfChannels: 1, sampleRate: 10 };
    cache.put('a', buf, 400);
    cache.put('b', buf, 400);
    expect(cache.has('a')).toBe(true);
    // 访问 a 使其成为最新，淘汰 b
    expect(cache.get('a')).toBeDefined();
    cache.put('c', buf, 400);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(cache.has('c')).toBe(true);
  });

  it('queues pre-unlock commands, replies to audio_has immediately, and preserves pause/resume offset', async () => {
    const mockCtx = new MockAudioContext();
    const engine = new WebAudioEngine({
      contextFactory: () => mockCtx,
      initialVolume: 0.8,
      maxCacheEntries: 1,
    });

    const replies: Array<{ id: string; has: boolean }> = [];
    const replyHas = (id: string, has: boolean) => {
      replies.push({ id, has });
    };

    // 解锁前先到达 audio_has（未命中）、audio_load 与 audio_play
    await engine.handleCommand({ type: 'audio_has', id: 'snd1' }, replyHas);
    expect(replies[0]).toEqual({ id: 'snd1', has: false });

    await engine.handleCommand(
      { type: 'audio_load', id: 'snd1', fmt: 0, audioBytes: new Uint8Array([1, 2, 3, 4]) },
      replyHas,
    );
    await engine.handleCommand({ type: 'audio_has', id: 'snd1' }, replyHas);
    expect(replies[1]).toEqual({ id: 'snd1', has: true });

    await engine.handleCommand(
      { type: 'audio_play', ch: 0, id: 'snd1', volume: 0.6, loops: 0, offsetMs: 1500 },
      replyHas,
    );
    expect(mockCtx.sources.length).toBe(0);

    // 首次用户交互解锁后应立即解码并按 1.5s 偏移起播
    await engine.unlock();
    expect(mockCtx.state).toBe('running');
    expect(mockCtx.sources.length).toBe(1);
    expect(mockCtx.sources[0]?.startedAt).toBeCloseTo(1.5, 4);

    // 推进时钟 2 秒（累计到 3.5 秒）后暂停，再恢复应从 3.5s 继续
    mockCtx.currentTime = 2.0;
    await engine.handleCommand({ type: 'audio_pause', ch: 0 }, replyHas);
    expect(mockCtx.sources[0]?.stopped).toBe(true);
    expect(engine.getSnapshot().channels[0]?.state).toBe('paused');

    // 长曲目暂停后，按键音可能把曲目从 LRU 中淘汰。
    await engine.handleCommand({ type: 'audio_load', id: 'key', fmt: 0, audioBytes: new Uint8Array([9]) }, replyHas);

    await engine.handleCommand({ type: 'audio_resume', ch: 0 }, replyHas);
    expect(mockCtx.sources.length).toBe(2);
    expect(mockCtx.sources[1]?.startedAt).toBeCloseTo(3.5, 4);

    // 主音量与静音控制验证
    engine.setMuted(true);
    expect(mockCtx.masterGains[1]?.gain.value).toBe(0);
    engine.setMuted(false);
    engine.setMasterVolume(0.5);
    expect(mockCtx.masterGains[1]?.gain.value).toBe(0.5);

    await engine.dispose();
  });

  it('prevents stale async decode from overwriting newer stop/play generation', async () => {
    let resolveDecode!: (buf: AudioBufferLike) => void;
    const mockCtx = new MockAudioContext();
    mockCtx.decodeAudioData = () =>
      new Promise<AudioBufferLike>((res) => {
        resolveDecode = res;
      });

    const engine = new WebAudioEngine({ contextFactory: () => mockCtx });
    await engine.unlock();

    const noop = () => {};
    const loadP = engine.handleCommand(
      { type: 'audio_load', id: 'slow', fmt: 0, audioBytes: new Uint8Array([9]) },
      noop,
    );
    const playP = engine.handleCommand(
      { type: 'audio_play', ch: 1, id: 'slow', volume: 1, loops: 0, offsetMs: 0 },
      noop,
    );
    // 解码尚未完成前停止通道 1
    await engine.handleCommand({ type: 'audio_stop', ch: 1 }, noop);

    resolveDecode({ duration: 2, length: 100, numberOfChannels: 1, sampleRate: 50 });
    await Promise.all([loadP, playP]);

    // 停播后不应再错误创建并启动源节点
    expect(mockCtx.sources.length).toBe(0);
    expect(engine.getSnapshot().channels[1]?.state).toBe('idle');
    await engine.dispose();
  });

  it('patches streaming 0xFFFFFFFF RIFF/data headers and decodes 16-bit PCM WAV synchronously', async () => {
    const pcmSamples = [0, 16384, -16384, 32767];
    const pcmBytes = new Uint8Array(pcmSamples.length * 2);
    const pcmView = new DataView(pcmBytes.buffer);
    pcmSamples.forEach((s, idx) => pcmView.setInt16(idx * 2, s, true));

    // 构造包含奇数长度 LIST chunk 与 0xFFFFFFFF 流式长度头的 WAV
    const listPayload = new Uint8Array([0x49, 0x4e, 0x46, 0x4f, 0x41]); // 5 字节 -> 需 1 字节对齐填充
    const wav = new Uint8Array(12 + 24 + 8 + 6 + 8 + pcmBytes.length);
    const view = new DataView(wav.buffer);
    const writeAscii = (off: number, text: string) => {
      for (let i = 0; i < text.length; i++) wav[off + i] = text.charCodeAt(i);
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 0xffffffff, true);
    writeAscii(8, 'WAVE');

    // fmt chunk
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 2, true); // stereo
    view.setUint32(24, 44100, true);
    view.setUint32(28, 44100 * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);

    // LIST chunk (size = 5, 含 1 字节 padding)
    writeAscii(36, 'LIST');
    view.setUint32(40, 5, true);
    wav.set(listPayload, 44);
    wav[49] = 0;

    // data chunk (0xFFFFFFFF)
    writeAscii(50, 'data');
    view.setUint32(54, 0xffffffff, true);
    wav.set(pcmBytes, 58);

    const patched = normalizeStreamingWav(wav);
    const patchedView = new DataView(patched.buffer);
    expect(patchedView.getUint32(4, true)).toBe(wav.byteLength - 8);
    expect(patchedView.getUint32(54, true)).toBe(pcmBytes.length);
    // 原缓冲应保持未被就地篡改
    expect(view.getUint32(4, true)).toBe(0xffffffff);

    const createdChannelData: Float32Array[][] = [];
    const mockCtx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: new MockAudioNode(),
      async resume() {},
      async close() {},
      createGain: () => new MockGainNode(),
      createBufferSource: () => new MockSourceNode(),
      createBuffer(channels, length, sampleRate) {
        const chArr = Array.from({ length: channels }, () => new Float32Array(length));
        createdChannelData.push(chArr);
        return {
          duration: length / sampleRate,
          length,
          numberOfChannels: channels,
          sampleRate,
          getChannelData: (c) => chArr[c]!,
        };
      },
      async decodeAudioData() {
        throw new Error('decodeAudioData should not be called for uncompressed PCM WAV');
      },
    };

    const engine = new WebAudioEngine({ contextFactory: () => mockCtx });
    await engine.unlock();
    await engine.handleCommand({ type: 'audio_load', id: 'pcm_stream', fmt: 0, audioBytes: wav }, () => {});
    await engine.handleCommand(
      { type: 'audio_play', ch: 0, id: 'pcm_stream', volume: 0.9, loops: 0, offsetMs: 0 },
      () => {},
    );

    expect(createdChannelData.length).toBe(1);
    expect(createdChannelData[0]?.[0]?.[0]).toBeCloseTo(0, 5);
    expect(createdChannelData[0]?.[1]?.[0]).toBeCloseTo(16384 / 32768, 5);
    expect(createdChannelData[0]?.[0]?.[1]).toBeCloseTo(-16384 / 32768, 5);
    expect(createdChannelData[0]?.[1]?.[1]).toBeCloseTo(32767 / 32768, 5);
    expect(engine.getSnapshot().channels[0]?.state).toBe('playing');
    await engine.dispose();
  });

  it('keeps unlocked=false and preserves queued playback when resume() stays suspended', async () => {
    const mockCtx = new MockAudioContext();
    let allowResume = false;
    mockCtx.resume = async () => {
      if (allowResume) {
        mockCtx.state = 'running';
      }
    };

    const engine = new WebAudioEngine({ contextFactory: () => mockCtx });
    // 自动开机阶段无用户手势，resume() 未进入 running
    await engine.unlock();
    expect(engine.getSnapshot().unlocked).toBe(false);

    await engine.handleCommand(
      { type: 'audio_load', id: 'boot_snd', fmt: 0, audioBytes: new Uint8Array([1, 2, 3]) },
      () => {},
    );
    await engine.handleCommand(
      { type: 'audio_play', ch: 0, id: 'boot_snd', volume: 0.7, loops: 0, offsetMs: 0 },
      () => {},
    );
    expect(mockCtx.sources.length).toBe(0);

    // 首次真实用户点击后 resume() 成功进入 running，排队的音频立即补播
    allowResume = true;
    await engine.unlock();
    expect(engine.getSnapshot().unlocked).toBe(true);
    expect(mockCtx.sources.length).toBe(1);
    expect(engine.getSnapshot().channels[0]?.state).toBe('playing');
    await engine.dispose();
  });
});
