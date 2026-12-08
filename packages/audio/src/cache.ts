import type { AudioBufferLike } from '@/types';

interface CacheEntry {
  buffer: AudioBufferLike;
  byteSize: number;
}

/**
 * 基于 SHA-256 `audio_id` 的有界 LRU 音频缓存，支持解码中并发去重。
 * // Why: 上游 `ProtocolSink` 每次播音前通过 `audio_has` 探测缓存，准确维护已缓存与在途解码集合可免除按键音等高频音频重复走 IPC 传输。
 */
export class AudioBufferCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly entries = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<AudioBufferLike | null>>();
  private totalBytes = 0;

  constructor(maxEntries = 64, maxBytes = 64 * 1024 * 1024) {
    this.maxEntries = Math.max(1, maxEntries);
    this.maxBytes = Math.max(1024, maxBytes);
  }

  get count(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  has(id: string): boolean {
    return this.entries.has(id) || this.pending.has(id);
  }

  get(id: string): AudioBufferLike | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    // 刷新 LRU 位置至队尾（最近使用）
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry.buffer;
  }

  getPending(id: string): Promise<AudioBufferLike | null> | undefined {
    return this.pending.get(id);
  }

  setPending(id: string, task: Promise<AudioBufferLike | null>): void {
    this.pending.set(id, task);
  }

  clearPending(id: string): void {
    this.pending.delete(id);
  }

  put(id: string, buffer: AudioBufferLike, estimatedByteSize?: number): void {
    const byteSize = Math.max(1, estimatedByteSize ?? buffer.length * Math.max(1, buffer.numberOfChannels) * 4);
    const existing = this.entries.get(id);
    if (existing) {
      this.totalBytes -= existing.byteSize;
      this.entries.delete(id);
    }
    this.entries.set(id, { buffer, byteSize });
    this.totalBytes += byteSize;
    this.evictIfNeeded(id);
  }

  private evictIfNeeded(keepId: string): void {
    while (this.entries.size > 1 && (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes)) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey || (oldestKey === keepId && this.entries.size === 1)) {
        break;
      }
      const victim = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (victim) {
        this.totalBytes = Math.max(0, this.totalBytes - victim.byteSize);
      }
    }
  }

  clear(): void {
    this.entries.clear();
    this.pending.clear();
    this.totalBytes = 0;
  }
}
