import {
  type BootPayload,
  type HelloAckPayload,
  type PowerEnvPayload,
  PROTOCOL_VERSION,
  type RunControlPayload,
  type SdPayload,
} from '@bbk-cappuccino/protocol';
import { TransportEventHub } from '@/emitter';
import type { EmuAudioCommand, EmuEvent, EmuFrameEvent, EmuTransport } from '@/transport';

const LCD_W = 240;
const LCD_H = 320;

const MOCK_KEYS_LAYOUT = [
  'LSK',
  'UP',
  'RSK',
  'LEFT',
  'OK',
  'RIGHT',
  'SEND',
  'DOWN',
  'POWER',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'STAR',
  '0',
  'HASH',
] as const;

function fillRect(buf: Uint8Array, x: number, y: number, w: number, h: number, r: number, g: number, b: number): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(LCD_W, x + w);
  const y1 = Math.min(LCD_H, y + h);
  for (let py = y0; py < y1; py++) {
    let rowIdx = (py * LCD_W + x0) * 3;
    for (let px = x0; px < x1; px++) {
      buf[rowIdx] = r;
      buf[rowIdx + 1] = g;
      buf[rowIdx + 2] = b;
      rowIdx += 3;
    }
  }
}

export interface MockTransportOptions {
  frameIntervalMs?: number;
}

/**
 * 零固件依赖的确定性合成传输实现，用于在无真实固件时开发与基准测试。
 */
export class MockTransport implements EmuTransport {
  readonly kind = 'mock' as const;

  private readonly frameIntervalMs: number;
  private readonly hub = new TransportEventHub();
  private readonly pressedKeys = new Set<string>();
  private readonly frameBuffer = new Uint8Array(LCD_W * LCD_H * 3);

  private connected = false;
  private booted = false;
  private paused = false;
  private speed = 1.0;
  private frameCount = 0;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private lastKeyAt = 'NONE';
  private sdMounted = false;
  private sdDir: string | null = null;

  constructor(options: MockTransportOptions = {}) {
    this.frameIntervalMs = options.frameIntervalMs ?? 33;
  }

  private emitFrame(): void {
    const f = ++this.frameCount;
    const buf = this.frameBuffer;

    // 咖啡主题深色渐变背景
    for (let y = 0; y < LCD_H; y++) {
      const t = y / LCD_H;
      const bgR = Math.round(18 + 26 * (1 - t));
      const bgG = Math.round(24 + 34 * (1 - t));
      const bgB = Math.round(38 + 44 * (1 - t));
      let idx = y * LCD_W * 3;
      for (let x = 0; x < LCD_W; x++) {
        buf[idx] = bgR;
        buf[idx + 1] = bgG;
        buf[idx + 2] = bgB;
        idx += 3;
      }
    }

    // 顶部状态栏
    fillRect(buf, 0, 0, LCD_W, 24, 242, 134, 48);
    // 动态扫描条（用于肉眼直观确认实时刷新率）
    const pulseX = (f * 6) % (LCD_W - 40);
    fillRect(buf, 12, 34, LCD_W - 24, 14, 30, 38, 52);
    fillRect(buf, 12 + pulseX, 34, 40, 14, 90, 210, 165);

    // 中部 3x7 虚拟按键状态网格
    const cellW = 64;
    const cellH = 26;
    const startX = 18;
    const startY = 64;
    for (let i = 0; i < MOCK_KEYS_LAYOUT.length; i++) {
      const keyName = MOCK_KEYS_LAYOUT[i]!;
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = startX + col * (cellW + 6);
      const y = startY + row * (cellH + 6);
      const active = this.pressedKeys.has(keyName);
      const recent = this.lastKeyAt === keyName;
      if (active) {
        fillRect(buf, x, y, cellW, cellH, 255, 164, 56);
      } else if (recent) {
        fillRect(buf, x, y, cellW, cellH, 74, 128, 184);
      } else {
        fillRect(buf, x, y, cellW, cellH, 46, 56, 74);
      }
      fillRect(buf, x + 6, y + 8, 10, 10, active ? 255 : 185, active ? 255 : 205, active ? 255 : 225);
    }

    // 底部帧计数进度条
    fillRect(buf, 16, 294, LCD_W - 32, 10, 32, 40, 56);
    const barW = Math.max(8, (f * 4) % (LCD_W - 32));
    fillRect(buf, 16, 294, barW, 10, 244, 180, 92);

    this.hub.emitFrame({
      width: LCD_W,
      height: LCD_H,
      roiX: 0,
      roiY: 0,
      fmt: 0,
      pixels: new Uint8Array(buf),
      receivedAtMs: performance.now(),
    });
  }

  async connect(): Promise<HelloAckPayload> {
    this.connected = true;
    const ack: HelloAckPayload = {
      protocol_version: PROTOCOL_VERSION,
      package_version: '0.2.0-mock',
      capabilities: ['mock', 'audio_protocol', 'device_state', 'screenshot'],
    };
    this.hub.emitEvent({ type: 'hello_ack', data: ack });
    return ack;
  }

  async boot(_params: BootPayload): Promise<void> {
    if (!this.connected) {
      await this.connect();
    }
    this.booted = true;
    this.paused = false;
    this.hub.emitEvent({
      type: 'ready',
      data: {
        firmware_dir: 'synthetic/mock',
        symbols_count: 0,
        width: LCD_W,
        height: LCD_H,
        sd_mounted: false,
        audio_sink: 'protocol',
        camera_mode: 'external',
      },
    });
    this.hub.emitEvent({
      type: 'device_state',
      data: { backlight: 1.0, backlight_level: 5, keypad_led: 0.7, vibrator: false },
    });
    this.emitFrame();
    if (this.timerId === null) {
      this.timerId = setInterval(() => {
        if (this.booted && !this.paused) {
          this.emitFrame();
          if (this.frameCount % 30 === 0) {
            this.hub.emitEvent({
              type: 'stats',
              data: {
                speed: this.speed,
                fps: Math.round(1000 / this.frameIntervalMs),
                tdma_ticks: this.frameCount * 7,
                total_steps: this.frameCount * 250_000,
                frame_count: this.frameCount,
                paused: this.paused,
              },
            });
          }
        }
      }, this.frameIntervalMs);
    }
  }

  async sendKey(code: string, down: boolean): Promise<void> {
    if (!this.booted) {
      this.hub.emitEvent({
        type: 'error',
        data: { code: 'not_booted', message: 'KEY rejected before boot completed', fatal: false },
      });
      return;
    }
    const upper = code.toUpperCase();
    if (down) {
      this.pressedKeys.add(upper);
      this.lastKeyAt = upper;
    } else {
      this.pressedKeys.delete(upper);
    }
    // Why: 按键状态变化后立即推送一帧，使前端能够精确测定按键到画面的端到端延迟。
    this.emitFrame();
  }

  async releaseAllKeys(): Promise<void> {
    this.pressedKeys.clear();
    if (this.booted) this.emitFrame();
  }

  async runControl(op: RunControlPayload): Promise<void> {
    if (op.op === 'pause') this.paused = true;
    if (op.op === 'resume') this.paused = false;
    if (op.op === 'speed' && typeof op.speed === 'number') this.speed = op.speed;
    if (op.op === 'reset') {
      this.frameCount = 0;
      this.pressedKeys.clear();
      this.emitFrame();
    }
  }

  async setPowerEnv(_env: PowerEnvPayload): Promise<void> {}

  async setSd(params: SdPayload): Promise<void> {
    if (params.op === 'insert') {
      this.sdMounted = true;
      this.sdDir = params.dir ?? params.image ?? 'virtual-sd-folder';
    } else {
      this.sdMounted = false;
      this.sdDir = null;
    }
    this.hub.emitEvent({
      type: 'storage',
      data: {
        sd_mounted: this.sdMounted,
        sd_image: null,
        pending_sd_image: null,
        sd_dir: this.sdDir,
        pending_sd_dir: null,
        requires_reset: false,
      },
    });
  }

  async requestScreenshot(_format: 'png' | 'rgb24' = 'rgb24'): Promise<void> {
    if (!this.booted) return;
    this.hub.emitEvent({
      type: 'screenshot_data',
      data: {
        width: LCD_W,
        height: LCD_H,
        fmt: 0,
        data: new Uint8Array(this.frameBuffer),
      },
    });
  }

  async sendCameraFrame(_width: number, _height: number, _rgb24: Uint8Array): Promise<void> {}

  async replyAudioHas(_id: string, _has: boolean): Promise<void> {}

  async ping(ts?: number): Promise<void> {
    this.hub.emitEvent({ type: 'pong', data: ts !== undefined ? { ts } : {} });
  }

  async shutdown(): Promise<void> {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.booted = false;
    this.connected = false;
    this.hub.emitEvent({ type: 'shutdown_ack', data: { flushed: true } });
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
