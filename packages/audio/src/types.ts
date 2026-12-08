import type { AudioRoute } from '@bbk-cappuccino/protocol';

export const NUM_AUDIO_CHANNELS = 8;

export interface AudioBufferLike {
  readonly duration: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  getChannelData?(channel: number): Float32Array;
}

export interface AudioParamLike {
  value: number;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): AudioNodeLike;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  onended: (() => void) | null;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

/**
 * 最小 WebAudio 上下文抽象接口，方便浏览器真实 `AudioContext` 与 Node Vitest 模拟实现零成本互通。
 */
export interface AudioContextLike {
  readonly state: 'suspended' | 'running' | 'closed';
  readonly currentTime: number;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  close(): Promise<void>;
  createGain(): GainNodeLike;
  createBufferSource(): AudioBufferSourceNodeLike;
  createBuffer?(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike>;
}

export interface AudioEngineOptions {
  maxCacheEntries?: number;
  maxCacheBytes?: number;
  initialVolume?: number;
  initialMuted?: boolean;
  contextFactory?: () => AudioContextLike;
}

export type ChannelPlaybackState = 'idle' | 'playing' | 'paused';

export interface AudioChannelSnapshot {
  ch: number;
  state: ChannelPlaybackState;
  audioId: string | null;
  volume: number;
  loops: number;
}

export interface AudioEngineSnapshot {
  unlocked: boolean;
  route: AudioRoute;
  masterVolume: number;
  muted: boolean;
  cachedCount: number;
  cachedBytes: number;
  channels: AudioChannelSnapshot[];
}
