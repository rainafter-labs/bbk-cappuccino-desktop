import { useEffect, useState } from 'react';
import type { EmuTransport } from '@bbk-cappuccino/emu-client';
import type { CameraRequestPayload } from '@bbk-cappuccino/protocol';

const DEFAULT_TARGET_WIDTH = 320;
const DEFAULT_TARGET_HEIGHT = 240;
const MIN_CAPTURE_WIDTH = 160;
const MIN_CAPTURE_HEIGHT = 120;
const MAX_CAPTURE_WIDTH = 640;
const MAX_CAPTURE_HEIGHT = 480;
const CAPTURE_INTERVAL_MS = 66; // ~15 FPS

export type CameraBridgeErrorKind = 'api_missing' | 'denied' | 'no_device' | 'error';

export interface CenterCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface CameraBridgeCallbacks {
  onLog?: (message: string) => void;
  onError?: (kind: CameraBridgeErrorKind, detail: string) => void;
}

export interface CameraBridgeEnv {
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createVideo?: () => HTMLVideoElement;
  createCanvas?: () => HTMLCanvasElement;
}

/** 计算等比居中裁切区域，确保不同宽高比的物理摄像头输入不会在手机取景器中拉伸变形。 */
export function computeCenterCropRect(srcW: number, srcH: number, dstW: number, dstH: number): CenterCropRect {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(0, srcW), sh: Math.max(0, srcH) };
  }
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;
  if (srcRatio > dstRatio) {
    const sw = Math.max(1, Math.round(srcH * dstRatio));
    return { sx: Math.floor((srcW - sw) / 2), sy: 0, sw, sh: srcH };
  }
  const sh = Math.max(1, Math.round(srcW / dstRatio));
  return { sx: 0, sy: Math.floor((srcH - sh) / 2), sw: srcW, sh };
}

/** 将 Canvas 2D 的 RGBA 像素缓冲区打包为连续 RGB24 字节流，支持复用输出缓冲区降低 GC 抖动。 */
export function rgbaToRgb24(rgba: Uint8ClampedArray | Uint8Array, out?: Uint8Array): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const rgb = out && out.length === pixelCount * 3 ? out : new Uint8Array(pixelCount * 3);
  for (let i = 0, j = 0; i < pixelCount * 4; i += 4, j += 3) {
    rgb[j] = rgba[i]!;
    rgb[j + 1] = rgba[i + 1]!;
    rgb[j + 2] = rgba[i + 2]!;
  }
  return rgb;
}

/** 归一化摄像头异常类型，便于向用户展示精准的权限或设备提示。 */
export function classifyCameraError(err: unknown): Exclude<CameraBridgeErrorKind, 'api_missing'> {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'denied';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'no_device';
  }
  return 'error';
}

function clampEven(val: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, Math.round(val)));
  return clamped - (clamped % 2);
}

/**
 * 桌面壳 WebView 摄像头按需采集与 Sidecar 推帧桥接器。
 * // Why: 仅在固件发出 `camera_request(active=true)` 时申请硬件摄像头并在退出预览时立即释放，
 * // 搭配单飞背压（in-flight guard）与 Raw Binary IPC 确保实时取景流畅且不堆积帧队列。
 */
export class WebCameraBridge {
  private callbacks: CameraBridgeCallbacks;
  private readonly env: CameraBridgeEnv;

  private sessionToken = 0;
  private opening = false;
  private inFlight = false;
  private transport: EmuTransport | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private videoMounted = false;
  private videoCleanup: (() => void) | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private rgbBuffer: Uint8Array | null = null;
  private targetW = DEFAULT_TARGET_WIDTH;
  private targetH = DEFAULT_TARGET_HEIGHT;
  private errorReportedForSession = false;
  private firstFrameLogged = false;
  private sendErrorLogged = false;

  constructor(callbacks: CameraBridgeCallbacks = {}, env: CameraBridgeEnv = {}) {
    this.callbacks = callbacks;
    this.env = env;
  }

  setCallbacks(callbacks: CameraBridgeCallbacks): void {
    this.callbacks = callbacks;
  }

  get isStreaming(): boolean {
    return this.stream !== null;
  }

  handleRequest(transport: EmuTransport, req: CameraRequestPayload): void {
    if (!req.active) {
      this.stop();
      return;
    }

    const nextW = clampEven(req.w || DEFAULT_TARGET_WIDTH, MIN_CAPTURE_WIDTH, MAX_CAPTURE_WIDTH);
    const nextH = clampEven(req.h || DEFAULT_TARGET_HEIGHT, MIN_CAPTURE_HEIGHT, MAX_CAPTURE_HEIGHT);
    this.targetW = nextW;
    this.targetH = nextH;

    // Why: 预览/拍照/录像切换期间固件会连续发送不同尺寸的 `camera_request(active=true)`，
    // 复用同一条活跃 MediaStream 仅更新输出尺寸，避免反复开关物理摄像头导致黑屏闪烁。
    if (this.transport === transport && (this.hasLiveTrack() || this.opening)) {
      return;
    }

    this.stop();
    this.transport = transport;
    this.errorReportedForSession = false;
    this.firstFrameLogged = false;
    this.sendErrorLogged = false;
    const token = ++this.sessionToken;
    this.opening = true;
    void this.openAndStart(transport, token);
  }

  stop(): void {
    this.sessionToken += 1;
    this.opening = false;
    this.inFlight = false;
    this.transport = null;
    this.firstFrameLogged = false;
    this.sendErrorLogged = false;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.videoCleanup !== null) {
      try {
        this.videoCleanup();
      } catch {
        // 忽略事件解绑异常
      }
      this.videoCleanup = null;
    }
    if (this.stream !== null) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // 忽略已停止轨道的二次停止异常
        }
      }
      this.stream = null;
    }
    if (this.video !== null) {
      try {
        this.video.pause();
        this.video.srcObject = null;
        if (this.videoMounted && typeof this.video.remove === 'function') {
          this.video.remove();
        }
      } catch {
        // 忽略清理异常
      }
      this.video = null;
      this.videoMounted = false;
    }
    this.canvas = null;
    this.ctx = null;
    this.rgbBuffer = null;
  }

  private hasLiveTrack(): boolean {
    if (!this.stream) return false;
    return this.stream.getVideoTracks().some((t) => t.readyState === 'live');
  }

  private resolveGetUserMedia(): ((constraints: MediaStreamConstraints) => Promise<MediaStream>) | null {
    if (this.env.getUserMedia) return this.env.getUserMedia;
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    ) {
      return (constraints) => navigator.mediaDevices.getUserMedia(constraints);
    }
    return null;
  }

  private reportErrorOnce(kind: CameraBridgeErrorKind, detail: string): void {
    if (this.errorReportedForSession) return;
    this.errorReportedForSession = true;
    this.callbacks.onLog?.(`camera(${kind}): ${detail}`);
    this.callbacks.onError?.(kind, detail);
  }

  private async openAndStart(transport: EmuTransport, token: number): Promise<void> {
    const getUserMedia = this.resolveGetUserMedia();
    if (!getUserMedia) {
      this.opening = false;
      this.reportErrorOnce('api_missing', 'navigator.mediaDevices.getUserMedia unavailable');
      return;
    }

    // Why: Linux WebKitGTK (2.54 + GStreamer) 中离屏或在 getUserMedia 之后同微任务新建的 <video>
    // 不会建立视频合成槽，导致 video.play() 永久挂起且 readyState 停留在 0（指示灯亮但一帧不出）。
    // 必须在申请流之前先将隐藏 <video> 挂载至 DOM 并显式写入 autoplay/muted/playsinline 属性。
    const { video, mounted } = this.createAndMountVideo();
    this.video = video;
    this.videoMounted = mounted;

    let acquired: MediaStream;
    try {
      try {
        acquired = await getUserMedia({
          video: {
            width: { ideal: Math.max(this.targetW, MAX_CAPTURE_WIDTH) },
            height: { ideal: Math.max(this.targetH, MAX_CAPTURE_HEIGHT) },
            frameRate: { ideal: 15 },
          },
          audio: false,
        });
      } catch (err) {
        const name = (err as { name?: string } | null)?.name ?? '';
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
          acquired = await getUserMedia({ video: true, audio: false });
        } else {
          throw err;
        }
      }
    } catch (err) {
      if (token === this.sessionToken) {
        this.stop();
        const kind = classifyCameraError(err);
        const msg = err instanceof Error ? err.message : String(err);
        this.reportErrorOnce(kind, msg);
      } else if (mounted && video && typeof video.remove === 'function') {
        video.remove();
      }
      return;
    }

    // Why: 若在用户点击权限弹窗期间固件已关闭相机，必须立即停掉刚拿到的流，防止摄像头灯常亮泄漏。
    if (token !== this.sessionToken) {
      for (const track of acquired.getTracks()) {
        try {
          track.stop();
        } catch {
          // 忽略
        }
      }
      if (mounted && video && typeof video.remove === 'function') {
        video.remove();
      }
      return;
    }

    // 若挂载后尚未经历布局帧（例如权限已缓存导致 getUserMedia 极快返回），让出一帧确保 WebKitGTK 完成挂载布局。
    if (mounted && typeof requestAnimationFrame === 'function') {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      if (token !== this.sessionToken) {
        for (const track of acquired.getTracks()) {
          try {
            track.stop();
          } catch {
            // 忽略
          }
        }
        return;
      }
    }

    if (!video) {
      for (const track of acquired.getTracks()) {
        try {
          track.stop();
        } catch {
          // 忽略
        }
      }
      this.stop();
      this.reportErrorOnce('api_missing', 'HTMLVideoElement unavailable');
      return;
    }

    const canvas = this.env.createCanvas ? this.env.createCanvas() : document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      for (const track of acquired.getTracks()) {
        try {
          track.stop();
        } catch {
          // 忽略
        }
      }
      this.stop();
      this.reportErrorOnce('error', 'Canvas 2D context unavailable');
      return;
    }

    // Why: 在调用 video.play() 前先挂载 stream/canvas 状态，确保摄像头预热期间若固件关闭相机，stop() 可立刻释放硬件轨道。
    this.stream = acquired;
    this.canvas = canvas;
    this.ctx = ctx;
    this.opening = false;

    const onReady = () => {
      this.captureAndPush(transport, token);
    };
    if (typeof video.addEventListener === 'function' && typeof video.removeEventListener === 'function') {
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('playing', onReady);
      this.videoCleanup = () => {
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('playing', onReady);
      };
    }

    video.srcObject = acquired;
    try {
      await video.play();
    } catch (err) {
      if (token === this.sessionToken) {
        this.stop();
        this.reportErrorOnce('error', err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (token !== this.sessionToken) {
      return;
    }

    this.callbacks.onLog?.(`camera: started capture (${this.targetW}x${this.targetH})`);

    this.captureAndPush(transport, token);
    this.timerId = setInterval(() => {
      this.captureAndPush(transport, token);
    }, CAPTURE_INTERVAL_MS);
  }

  private createAndMountVideo(): { video: HTMLVideoElement | null; mounted: boolean } {
    if (this.env.createVideo) {
      const video = this.env.createVideo();
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      return { video, mounted: false };
    }
    if (typeof document === 'undefined') {
      return { video: null, mounted: false };
    }
    const video = document.createElement('video');
    video.setAttribute('autoplay', '');
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    let mounted = false;
    if (document.body) {
      // Why: 必须保留在视口内非零尺寸且不使用 display:none / visibility:hidden，否则 WebKitGTK 会跳过视频管线渲染。
      video.style.cssText =
        'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;z-index:-1;';
      document.body.appendChild(video);
      mounted = true;
    }
    return { video, mounted };
  }

  private captureAndPush(transport: EmuTransport, token: number): void {
    if (token !== this.sessionToken || this.inFlight || !this.video || !this.canvas || !this.ctx) {
      return;
    }
    const srcW = this.video.videoWidth;
    const srcH = this.video.videoHeight;
    if (this.video.readyState < 2 || srcW <= 0 || srcH <= 0) {
      return;
    }

    const dstW = this.targetW;
    const dstH = this.targetH;
    if (this.canvas.width !== dstW || this.canvas.height !== dstH) {
      this.canvas.width = dstW;
      this.canvas.height = dstH;
    }

    const { sx, sy, sw, sh } = computeCenterCropRect(srcW, srcH, dstW, dstH);
    this.ctx.drawImage(this.video, sx, sy, sw, sh, 0, 0, dstW, dstH);
    const imgData = this.ctx.getImageData(0, 0, dstW, dstH);
    this.rgbBuffer = rgbaToRgb24(imgData.data, this.rgbBuffer ?? undefined);

    this.inFlight = true;
    void transport
      .sendCameraFrame(dstW, dstH, this.rgbBuffer)
      .then(() => {
        if (token === this.sessionToken && !this.firstFrameLogged) {
          this.firstFrameLogged = true;
          this.callbacks.onLog?.(`camera: first frame sent (${dstW}x${dstH}, src=${srcW}x${srcH})`);
        }
      })
      .catch((err) => {
        if (token === this.sessionToken && !this.sendErrorLogged) {
          this.sendErrorLogged = true;
          this.callbacks.onLog?.(`camera sendFrame failed: ${String(err)}`);
        }
      })
      .finally(() => {
        this.inFlight = false;
      });
  }
}

/** React 生命周期封装：组件卸载时自动释放硬件摄像头与定时器。 */
export function useCameraBridge(callbacks: CameraBridgeCallbacks): WebCameraBridge {
  const [bridge] = useState(() => new WebCameraBridge());

  useEffect(() => {
    bridge.setCallbacks(callbacks);
  }, [bridge, callbacks]);

  useEffect(() => {
    return () => {
      bridge.stop();
    };
  }, [bridge]);

  return bridge;
}
