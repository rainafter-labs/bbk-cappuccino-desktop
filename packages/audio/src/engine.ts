import type { EmuAudioCommand } from '@bbk-cappuccino/emu-client';
import { AUDIO_FMT_ENCODED, type AudioRoute } from '@bbk-cappuccino/protocol';
import { AudioBufferCache } from '@/cache';
import {
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioEngineOptions,
  type AudioEngineSnapshot,
  type ChannelPlaybackState,
  type GainNodeLike,
  NUM_AUDIO_CHANNELS,
} from '@/types';
import { normalizeStreamingWav, tryDecodePcmWavSync } from '@/wav';

interface ChannelSlot {
  ch: number;
  state: ChannelPlaybackState;
  audioId: string | null;
  volume: number;
  loops: number;
  remainingLoops: number;
  startedAtCtxTime: number;
  pausedOffsetSec: number;
  pausedBuffer: AudioBufferLike | null;
  playGen: number;
  gainNode: GainNodeLike | null;
  sourceNode: AudioBufferSourceNodeLike | null;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function createBrowserAudioContext(): AudioContextLike {
  const Ctor =
    typeof window !== 'undefined'
      ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;
  if (!Ctor) {
    throw new Error('WebAudio AudioContext is unavailable in this environment');
  }
  return new Ctor() as unknown as AudioContextLike;
}

/**
 * 基础 8 通道 WebAudio 播放引擎（P1），消费 sidecar 下发的 `audio_*` 指令流。
 * // Why: 所有通道汇入 `deviceBus -> masterGain -> destination`，为 P3 阶段无痛插入遮挡低通、HRTF 空间化与房间混响预留图节点边界。
 */
export class WebAudioEngine {
  private readonly cache: AudioBufferCache;
  private readonly rawPending = new Map<string, Uint8Array>();
  private readonly preUnlockQueue: EmuAudioCommand[] = [];
  private readonly contextFactory: () => AudioContextLike;
  private readonly channels: ChannelSlot[];

  private ctx: AudioContextLike | null = null;
  private deviceBus: GainNodeLike | null = null;
  private masterGain: GainNodeLike | null = null;
  private unlocked = false;
  private disposed = false;
  private route: AudioRoute = 'speaker';
  private masterVolume: number;
  private muted: boolean;

  constructor(options: AudioEngineOptions = {}) {
    this.cache = new AudioBufferCache(options.maxCacheEntries, options.maxCacheBytes);
    this.contextFactory = options.contextFactory ?? createBrowserAudioContext;
    this.masterVolume = clamp01(options.initialVolume ?? 0.85);
    this.muted = Boolean(options.initialMuted ?? false);
    this.channels = Array.from({ length: NUM_AUDIO_CHANNELS }, (_, ch) => ({
      ch,
      state: 'idle',
      audioId: null,
      volume: 1.0,
      loops: 0,
      remainingLoops: 0,
      startedAtCtxTime: 0,
      pausedOffsetSec: 0,
      pausedBuffer: null,
      playGen: 0,
      gainNode: null,
      sourceNode: null,
    }));
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  private ensureContextGraph(): AudioContextLike {
    if (this.ctx) return this.ctx;
    const ctx = this.contextFactory();
    const deviceBus = ctx.createGain();
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.masterVolume;
    deviceBus.connect(masterGain);
    masterGain.connect(ctx.destination);

    for (const slot of this.channels) {
      const chGain = ctx.createGain();
      chGain.gain.value = slot.volume;
      chGain.connect(deviceBus);
      slot.gainNode = chGain;
    }

    this.ctx = ctx;
    this.deviceBus = deviceBus;
    this.masterGain = masterGain;
    return ctx;
  }

  private syncMasterGain(): void {
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
    }
  }

  /**
   * 由用户首次交互调用以激活 `AudioContext`（满足浏览器自动播放策略），并仅在确认进入 `running` 后重放解锁前缓冲的音频控制指令。
   */
  async unlock(): Promise<void> {
    if (this.disposed) return;
    const ctx = this.ensureContextGraph();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (err) {
        console.warn('[audio] AudioContext.resume rejected:', err);
      }
    }
    const readState = (): AudioContextLike['state'] => ctx.state;
    if (readState() !== 'running') {
      return;
    }
    this.unlocked = true;

    // 先解码解锁前缓存的原始 WAV 载荷，再顺序执行排队的播放/音量指令
    const pendingRaw = Array.from(this.rawPending.entries());
    this.rawPending.clear();
    for (const [id, bytes] of pendingRaw) {
      await this.decodeAndCache(id, bytes);
    }

    if (this.preUnlockQueue.length > 0) {
      const queued = this.preUnlockQueue.splice(0, this.preUnlockQueue.length);
      for (const cmd of queued) {
        await this.dispatchUnlockedCommand(cmd);
      }
    }
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = clamp01(volume);
    this.syncMasterGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
  }

  getSnapshot(): AudioEngineSnapshot {
    return {
      unlocked: this.unlocked,
      route: this.route,
      masterVolume: this.masterVolume,
      muted: this.muted,
      cachedCount: this.cache.count,
      cachedBytes: this.cache.bytes,
      channels: this.channels.map((s) => ({
        ch: s.ch,
        state: s.state,
        audioId: s.audioId,
        volume: s.volume,
        loops: s.loops,
      })),
    };
  }

  /**
   * 直传音频的 audio_has 同时确认解码结果，失败后由模拟器回退到 WAV。
   */
  async handleCommand(
    cmd: EmuAudioCommand,
    replyHas: (id: string, has: boolean) => void | Promise<void>,
  ): Promise<void> {
    if (this.disposed) return;

    if (cmd.type === 'audio_has') {
      const pending = this.cache.getPending(cmd.id);
      if (pending) await pending;
      if (this.disposed) return;
      const has = !!this.cache.get(cmd.id) || this.rawPending.has(cmd.id);
      await replyHas(cmd.id, has);
      return;
    }

    if (cmd.type === 'audio_route') {
      this.route = cmd.route;
      return;
    }

    if (cmd.type === 'audio_load') {
      // 音频上下文尚未解锁时也可以解码，播放指令仍等待用户手势。
      if (!this.ctx && cmd.fmt !== AUDIO_FMT_ENCODED) {
        this.rememberRawPending(cmd.id, cmd.audioBytes);
        return;
      }
      await this.decodeAndCache(cmd.id, cmd.audioBytes, cmd.fmt === AUDIO_FMT_ENCODED);
      return;
    }

    if (!this.unlocked) {
      // 未解锁前仅缓冲有限数量控制指令，避免长期挂机内存无限增长
      if (this.preUnlockQueue.length >= 64) {
        this.preUnlockQueue.shift();
      }
      this.preUnlockQueue.push(cmd);
      return;
    }

    await this.dispatchUnlockedCommand(cmd);
  }

  private rememberRawPending(id: string, bytes: Uint8Array): void {
    this.rawPending.delete(id);
    this.rawPending.set(id, new Uint8Array(bytes));
    while (this.rawPending.size > 32) {
      const oldest = this.rawPending.keys().next().value;
      if (!oldest) break;
      this.rawPending.delete(oldest);
    }
  }

  private async decodeAndCache(id: string, bytes: Uint8Array, encoded = false): Promise<AudioBufferLike | null> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const inflight = this.cache.getPending(id);
    if (inflight) return inflight;

    const ctx = this.ensureContextGraph();
    const normalized = encoded ? bytes : normalizeStreamingWav(bytes);
    const syncBuf = encoded ? null : tryDecodePcmWavSync(ctx, normalized);
    if (syncBuf) {
      if (!this.disposed) {
        this.cache.put(id, syncBuf);
      }
      return syncBuf;
    }

    // Why: WebAudio `decodeAudioData` 会分离传入的 ArrayBuffer 所有权，必须切片拷贝以免影响外部切片。
    const ownedCopy = normalized.slice().buffer;
    const task = ctx
      .decodeAudioData(ownedCopy)
      .then((buf) => {
        if (!this.disposed) {
          this.cache.put(id, buf);
        }
        return buf;
      })
      .catch((err) => {
        console.warn('[audio] decodeAudioData failed:', id, err);
        return null;
      })
      .finally(() => {
        this.cache.clearPending(id);
      });

    this.cache.setPending(id, task);
    return task;
  }

  private async resolveBuffer(id: string): Promise<AudioBufferLike | null> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const inflight = this.cache.getPending(id);
    if (inflight) return inflight;
    const raw = this.rawPending.get(id);
    if (raw) {
      this.rawPending.delete(id);
      return this.decodeAndCache(id, raw);
    }
    return null;
  }

  private getSlot(ch: number): ChannelSlot | null {
    if (!Number.isInteger(ch) || ch < 0 || ch >= NUM_AUDIO_CHANNELS) {
      return null;
    }
    return this.channels[ch] ?? null;
  }

  private stopSourceNode(slot: ChannelSlot): void {
    if (!slot.sourceNode) return;
    const src = slot.sourceNode;
    slot.sourceNode = null;
    src.onended = null;
    try {
      src.stop();
    } catch {
      // 已自然结束的源节点再次 stop 可能抛出 InvalidStateError，忽略即可
    }
    try {
      src.disconnect();
    } catch {
      // 忽略重复断开异常
    }
  }

  private async dispatchUnlockedCommand(cmd: EmuAudioCommand): Promise<void> {
    switch (cmd.type) {
      case 'audio_play':
        await this.playChannel(cmd.ch, cmd.id, cmd.volume, cmd.loops, cmd.offsetMs);
        break;
      case 'audio_pause':
        this.pauseChannel(cmd.ch);
        break;
      case 'audio_resume':
        await this.resumeChannel(cmd.ch);
        break;
      case 'audio_stop':
        this.stopChannel(cmd.ch);
        break;
      case 'audio_volume':
        this.setChannelVolume(cmd.ch, cmd.volume);
        break;
      case 'audio_route':
        this.route = cmd.route;
        break;
      default:
        break;
    }
  }

  private async playChannel(
    ch: number,
    audioId: string,
    volume: number,
    loops: number,
    offsetMs: number,
  ): Promise<void> {
    const slot = this.getSlot(ch);
    if (!slot) return;

    const gen = ++slot.playGen;
    this.stopSourceNode(slot);
    slot.audioId = audioId;
    slot.pausedBuffer = null;
    slot.volume = clamp01(volume);
    slot.loops = loops;
    slot.remainingLoops = loops > 0 ? loops : 0;
    if (slot.gainNode) {
      slot.gainNode.gain.value = slot.volume;
    }

    const buffer = await this.resolveBuffer(audioId);
    if (this.disposed || slot.playGen !== gen || !buffer) {
      if (slot.playGen === gen && !buffer) {
        slot.state = 'idle';
      }
      return;
    }

    this.startBufferOnSlot(slot, buffer, Math.max(0, offsetMs / 1000), gen);
  }

  private startBufferOnSlot(slot: ChannelSlot, buffer: AudioBufferLike, requestedOffsetSec: number, gen: number): void {
    const ctx = this.ensureContextGraph();
    if (!slot.gainNode) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    let offsetSec = Math.max(0, requestedOffsetSec);
    if (buffer.duration > 0 && offsetSec >= buffer.duration) {
      if (slot.loops < 0) {
        offsetSec = offsetSec % buffer.duration;
      } else {
        slot.state = 'idle';
        slot.sourceNode = null;
        return;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = slot.loops < 0;
    src.connect(slot.gainNode);

    src.onended = () => {
      if (this.disposed || slot.playGen !== gen || slot.state !== 'playing') {
        return;
      }
      if (slot.remainingLoops > 0) {
        slot.remainingLoops -= 1;
        this.startBufferOnSlot(slot, buffer, 0, gen);
        return;
      }
      slot.state = 'idle';
      slot.sourceNode = null;
      slot.pausedOffsetSec = 0;
    };

    slot.sourceNode = src;
    slot.startedAtCtxTime = ctx.currentTime - offsetSec;
    slot.pausedOffsetSec = offsetSec;
    slot.state = 'playing';
    src.start(0, offsetSec);
  }

  private pauseChannel(ch: number): void {
    const slot = this.getSlot(ch);
    if (!slot || slot.state !== 'playing' || !this.ctx) return;

    const elapsed = Math.max(0, this.ctx.currentTime - slot.startedAtCtxTime);
    // 正在播放的长曲目可能已被按键音挤出缓存，暂停期间保留源节点的缓冲区。
    const buffer = slot.sourceNode?.buffer ?? null;
    slot.pausedBuffer = buffer;
    if (buffer && buffer.duration > 0) {
      slot.pausedOffsetSec = slot.loops < 0 ? elapsed % buffer.duration : Math.min(buffer.duration, elapsed);
    } else {
      slot.pausedOffsetSec = elapsed;
    }

    slot.playGen += 1;
    this.stopSourceNode(slot);
    slot.state = 'paused';
  }

  private async resumeChannel(ch: number): Promise<void> {
    const slot = this.getSlot(ch);
    if (!slot || slot.state !== 'paused' || !slot.audioId) return;

    const gen = ++slot.playGen;
    const buffer = slot.pausedBuffer ?? (await this.resolveBuffer(slot.audioId));
    if (this.disposed || slot.playGen !== gen || !buffer) return;
    slot.pausedBuffer = null;
    this.startBufferOnSlot(slot, buffer, slot.pausedOffsetSec, gen);
  }

  private stopChannel(ch: number): void {
    const slot = this.getSlot(ch);
    if (!slot) return;
    slot.playGen += 1;
    this.stopSourceNode(slot);
    slot.state = 'idle';
    slot.audioId = null;
    slot.pausedBuffer = null;
    slot.pausedOffsetSec = 0;
    slot.remainingLoops = 0;
  }

  private setChannelVolume(ch: number, volume: number): void {
    const slot = this.getSlot(ch);
    if (!slot) return;
    slot.volume = clamp01(volume);
    if (slot.gainNode) {
      slot.gainNode.gain.value = slot.volume;
    }
  }

  stopAll(): void {
    for (let i = 0; i < NUM_AUDIO_CHANNELS; i++) {
      this.stopChannel(i);
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.stopAll();
    this.rawPending.clear();
    this.preUnlockQueue.length = 0;
    this.cache.clear();
    try {
      this.deviceBus?.disconnect();
      this.masterGain?.disconnect();
    } catch {
      // 忽略断开异常
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.deviceBus = null;
    this.masterGain = null;
    if (ctx && ctx.state !== 'closed') {
      await ctx.close().catch(() => {});
    }
  }
}
