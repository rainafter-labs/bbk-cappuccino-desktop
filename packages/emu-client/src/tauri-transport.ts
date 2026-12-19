import { Channel, invoke } from '@tauri-apps/api/core';
import type {
  AudioRoute,
  BootPayload,
  HelloAckPayload,
  PowerEnvPayload,
  RunControlPayload,
  SdPayload,
} from '@bbk-cappuccino/protocol';
import { TransportEventHub } from '@/emitter';
import { AudioAssembler } from '@/audio-assembler';
import type { EmuAudioCommand, EmuEvent, EmuFrameEvent, EmuTransport } from '@/transport';

const textDecoder = new TextDecoder();

/**
 * 解析 Rust `BridgeHub::bind_audio_channel` 发送的二进制音频通道数据包：
 * - `0x00` + UTF-8 JSON：控制类音频指令（`audio_has` / `audio_play` / `audio_pause` 等）
 * - `0x01` + `[u16 BE id_len][UTF-8 id][u8 fmt][raw wav bytes]`：`audio_load` 原始音频载荷
 * // Why: 复用同一有序 Raw 通道避免 `audio_load` 序列化为数千万个 JSON 数字，同时保证加载与播放指令严格 FIFO 顺序。
 */
export function decodeBridgeAudioPacket(buf: ArrayBuffer): EmuAudioCommand | null {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 2) {
    return null;
  }
  const view = new DataView(buf);
  const tag = view.getUint8(0);
  if (tag === 0x00) {
    const jsonText = textDecoder.decode(new Uint8Array(buf, 1));
    return JSON.parse(jsonText) as EmuAudioCommand;
  }
  if (tag === 0x01) {
    if (buf.byteLength < 4) return null;
    const idLen = view.getUint16(1, false);
    if (buf.byteLength < 3 + idLen + 1) return null;
    const id = textDecoder.decode(new Uint8Array(buf, 3, idLen));
    const fmt = view.getUint8(3 + idLen);
    const audioBytes = new Uint8Array(buf, 3 + idLen + 1);
    return {
      type: 'audio_load',
      id,
      fmt,
      audioBytes,
    };
  }
  return null;
}

/**
 * 基于 Tauri v2 IPC 与 `SidecarSupervisor` 通信的桌面传输实现。
 * // Why: 二进制 LCD 帧与音频加载均通过 `Channel<ArrayBuffer>` 直接传输，绕过 JSON/Base64 编解码开销。
 */
export class TauriTransport implements EmuTransport {
  readonly kind = 'tauri' as const;

  private readonly hub = new TransportEventHub();
  private readonly audio = new AudioAssembler();
  private bindPromise: Promise<void> | null = null;

  private async ensureChannels(): Promise<void> {
    if (this.bindPromise) return this.bindPromise;

    this.bindPromise = (async () => {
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

      const eventCh = new Channel<
        EmuEvent | { type: 'screenshot_data'; data: { width: number; height: number; fmt: number; data: number[] } }
      >();
      eventCh.onmessage = (ev) => {
        if (ev.type === 'fatal' || ev.type === 'shutdown_ack') this.audio.reset();
        if (ev.type === 'screenshot_data' && !(ev.data.data instanceof Uint8Array)) {
          this.hub.emitEvent({
            type: 'screenshot_data',
            data: {
              width: ev.data.width,
              height: ev.data.height,
              fmt: ev.data.fmt,
              data: new Uint8Array(ev.data.data),
            },
          });
          return;
        }
        this.hub.emitEvent(ev as EmuEvent);
      };

      const audioCh = new Channel<ArrayBuffer>();
      audioCh.onmessage = (buf) => {
        let cmd: EmuAudioCommand | null;
        try {
          const packet = decodeBridgeAudioPacket(buf);
          if (!packet) return;
          cmd = this.audio.accept(packet);
        } catch (error) {
          this.audio.reset();
          this.hub.emitEvent({
            type: 'error',
            data: { code: 'audio_decode_error', message: String(error), fatal: false },
          });
          return;
        }
        if (cmd) this.hub.emitAudio(cmd);
      };

      await Promise.all([
        invoke('subscribe_frames', { channel: frameCh }),
        invoke('subscribe_events', { channel: eventCh }),
        invoke('subscribe_audio', { channel: audioCh }),
      ]);
    })();

    try {
      await this.bindPromise;
    } catch (err) {
      this.bindPromise = null;
      throw err;
    }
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

  async setSd(params: SdPayload): Promise<void> {
    await invoke('sidecar_sd', { params });
  }

  async requestScreenshot(format: 'png' | 'rgb24' = 'png'): Promise<void> {
    await invoke('sidecar_request_screenshot', { format });
  }

  /**
   * 通过 Tauri v2 Raw Binary IPC 直传摄像头 RGB24 帧，避免 JSON 数组序列化开销。
   * 二进制布局：`[u16 BE width][u16 BE height][RGB24 原始像素]`。
   */
  async sendCameraFrame(width: number, height: number, rgb24: Uint8Array): Promise<void> {
    const packet = new Uint8Array(4 + rgb24.byteLength);
    const view = new DataView(packet.buffer);
    view.setUint16(0, width, false);
    view.setUint16(2, height, false);
    packet.set(rgb24, 4);
    await invoke('sidecar_send_camera_frame', packet);
  }

  async replyAudioHas(id: string, has: boolean): Promise<void> {
    await invoke('sidecar_reply_audio_has', { id, has });
  }

  async ping(ts?: number): Promise<void> {
    await invoke('sidecar_ping', { ts: ts ?? null });
  }

  async shutdown(): Promise<void> {
    await invoke('sidecar_stop');
    this.audio.reset();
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
