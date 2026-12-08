import type { EmuAudioCommand, EmuEvent, EmuFrameEvent } from '@/transport';

/**
 * 传输层事件分发中心，集中管理帧、控制事件与音频指令的三类订阅者集合。
 * // Why: MockTransport 与 TauriTransport 共享同一套订阅/退订生命周期与派发逻辑，避免重复维护 6 个 Set 样板方法。
 */
export class TransportEventHub {
  private readonly frameListeners = new Set<(frame: EmuFrameEvent) => void>();
  private readonly eventListeners = new Set<(ev: EmuEvent) => void>();
  private readonly audioListeners = new Set<(cmd: EmuAudioCommand) => void>();

  onFrame(cb: (frame: EmuFrameEvent) => void): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  onEvent(cb: (ev: EmuEvent) => void): () => void {
    this.eventListeners.add(cb);
    return () => this.eventListeners.delete(cb);
  }

  onAudio(cb: (cmd: EmuAudioCommand) => void): () => void {
    this.audioListeners.add(cb);
    return () => this.audioListeners.delete(cb);
  }

  emitFrame(frame: EmuFrameEvent): void {
    for (const cb of this.frameListeners) cb(frame);
  }

  emitEvent(ev: EmuEvent): void {
    for (const cb of this.eventListeners) cb(ev);
  }

  emitAudio(cmd: EmuAudioCommand): void {
    for (const cb of this.audioListeners) cb(cmd);
  }
}
