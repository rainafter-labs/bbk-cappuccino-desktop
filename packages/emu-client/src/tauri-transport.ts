import { Channel, invoke } from '@tauri-apps/api/core';
import type {
  AudioRoute,
  BootPayload,
  HelloAckPayload,
  PowerEnvPayload,
  RunControlPayload,
} from '@bbk-cappuccino/protocol';
import { TransportEventHub } from '@/emitter';
import type { EmuAudioCommand, EmuEvent, EmuFrameEvent, EmuTransport } from '@/transport';

/**
 * 基于 Tauri v2 IPC 与 `SidecarSupervisor` 通信的桌面传输实现。
 * // Why: 二进制 LCD 帧通过 `Channel<ArrayBuffer>`（9 字节大端头 + 原始像素）直接传输，绕过 Base64 编解码开销。
 */
export class TauriTransport implements EmuTransport {
  readonly kind = 'tauri' as const;

  private readonly hub = new TransportEventHub();
  private channelsBound = false;

  private async ensureChannels(): Promise<void> {
    if (this.channelsBound) return;
    this.channelsBound = true;

    const frameCh = new Channel<ArrayBuffer>();
    frameCh.onmessage = (buf) => {
      if (!(buf instanceof ArrayBuffer) || buf.byteLength < 9) return;
      const view = new DataView(buf);
      const width = view.getUint16(0, false);
      const height = view.getUint16(2, false);
      const roiX = view.getUint16(4, false);
      const roiY = view.getUint16(6, false);
      const fmt = view.getUint8(8);
      const pixels = new Uint8Array(buf, 9);
      this.hub.emitFrame({
        width,
        height,
        roiX,
        roiY,
        fmt,
        pixels,
        receivedAtMs: performance.now(),
      });
    };

    const eventCh = new Channel<EmuEvent>();
    eventCh.onmessage = (ev) => {
      this.hub.emitEvent(ev);
    };

    const audioCh = new Channel<
      EmuAudioCommand | { type: 'audio_load'; id: string; fmt: number; audioBytes: number[] }
    >();
    audioCh.onmessage = (cmd) => {
      if (cmd.type === 'audio_load' && !(cmd.audioBytes instanceof Uint8Array)) {
        this.hub.emitAudio({
          type: 'audio_load',
          id: cmd.id,
          fmt: cmd.fmt,
          audioBytes: new Uint8Array(cmd.audioBytes),
        });
        return;
      }
      this.hub.emitAudio(cmd as EmuAudioCommand);
    };

    await invoke('subscribe_frames', { channel: frameCh });
    await invoke('subscribe_events', { channel: eventCh });
    await invoke('subscribe_audio', { channel: audioCh });
  }

  async connect(): Promise<HelloAckPayload> {
    await this.ensureChannels();
    return invoke<HelloAckPayload>('sidecar_start');
  }

  async boot(params: BootPayload): Promise<void> {
    await this.ensureChannels();
    await invoke('sidecar_boot', { params });
  }

  async sendKey(code: string, down: boolean): Promise<void> {
    await invoke('sidecar_send_key', { code, down });
  }

  async releaseAllKeys(): Promise<void> {
    await invoke('sidecar_release_all_keys');
  }

  async runControl(op: RunControlPayload): Promise<void> {
    await invoke('sidecar_run_control', { params: op });
  }

  async setPowerEnv(env: PowerEnvPayload): Promise<void> {
    await invoke('sidecar_set_power_env', { params: env });
  }

  async requestScreenshot(format: 'png' | 'rgb24' = 'png'): Promise<void> {
    await invoke('sidecar_request_screenshot', { format });
  }

  async sendCameraFrame(width: number, height: number, rgb24: Uint8Array): Promise<void> {
    await invoke('sidecar_send_camera_frame', {
      width,
      height,
      rgb24: Array.from(rgb24),
    });
  }

  async replyAudioHas(id: string, has: boolean): Promise<void> {
    await invoke('sidecar_reply_audio_has', { id, has });
  }

  async ping(ts?: number): Promise<void> {
    await invoke('sidecar_ping', { ts: ts ?? null });
  }

  async shutdown(): Promise<void> {
    await invoke('sidecar_stop');
  }

  onFrame(cb: (frame: EmuFrameEvent) => void): () => void {
    return this.hub.onFrame(cb);
  }

  onEvent(cb: (ev: EmuEvent) => void): () => void {
    return this.hub.onEvent(cb);
  }

  onAudio(cb: (cmd: EmuAudioCommand) => void): () => void {
    return this.hub.onAudio(cb);
  }
}

export type { AudioRoute };
