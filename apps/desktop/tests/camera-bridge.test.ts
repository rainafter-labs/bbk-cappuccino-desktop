import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EmuTransport } from '@bbk-cappuccino/emu-client';
import {
  classifyCameraError,
  computeCenterCropRect,
  rgbaToRgb24,
  WebCameraBridge,
  type CameraBridgeErrorKind,
} from '@/hooks/useCameraBridge';

function createFakeStream() {
  const stop = vi.fn<() => void>();
  const track = { readyState: 'live', stop } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stop };
}

function createFakeCanvasAndVideo(srcW = 640, srcH = 480) {
  const play = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const pause = vi.fn<() => void>();
  const video = {
    muted: false,
    playsInline: false,
    srcObject: null as MediaStream | null,
    readyState: 4,
    videoWidth: srcW,
    videoHeight: srcH,
    play,
    pause,
  } as unknown as HTMLVideoElement;

  const drawImage = vi.fn<(...args: unknown[]) => void>();
  const getImageData = vi.fn<(_x: number, _y: number, w: number, h: number) => ImageData>(
    (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 10;
        data[i + 1] = 20;
        data[i + 2] = 30;
        data[i + 3] = 255;
      }
      return { data } as ImageData;
    },
  );
  const ctx = { drawImage, getImageData } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn<() => CanvasRenderingContext2D>(() => ctx),
  } as unknown as HTMLCanvasElement;

  return { video, canvas, drawImage, getImageData };
}

function createFakeTransport(sendImpl?: (w: number, h: number, rgb24: Uint8Array) => Promise<void>) {
  const sendCameraFrame = vi.fn<(w: number, h: number, rgb24: Uint8Array) => Promise<void>>(
    sendImpl ?? (async () => {}),
  );
  const transport = {
    kind: 'tauri',
    sendCameraFrame,
  } as unknown as EmuTransport;
  return { transport, sendCameraFrame };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('WebCameraBridge and camera helpers', () => {
  it('computes distortion-free center crop rectangles and packs RGBA to RGB24', () => {
    expect(computeCenterCropRect(640, 480, 240, 320)).toEqual({ sx: 140, sy: 0, sw: 360, sh: 480 });
    expect(computeCenterCropRect(480, 640, 320, 240)).toEqual({ sx: 0, sy: 140, sw: 480, sh: 360 });
    expect(computeCenterCropRect(640, 480, 320, 240)).toEqual({ sx: 0, sy: 0, sw: 640, sh: 480 });

    const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 128]);
    const buf = new Uint8Array(6);
    const out = rgbaToRgb24(rgba, buf);
    expect(out).toBe(buf);
    expect(Array.from(out)).toEqual([1, 2, 3, 4, 5, 6]);

    expect(classifyCameraError({ name: 'NotAllowedError' })).toBe('denied');
    expect(classifyCameraError({ name: 'NotFoundError' })).toBe('no_device');
    expect(classifyCameraError(new Error('boom'))).toBe('error');
  });

  it('captures frames on camera_request, reuses stream on resize, enforces single-flight backpressure, and releases on stop', async () => {
    vi.useFakeTimers();
    const { stream, stop } = createFakeStream();
    const { video, canvas } = createFakeCanvasAndVideo(640, 480);
    const getUserMedia = vi
      .fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>()
      .mockResolvedValue(stream);

    let resolveFrame!: () => void;
    const { transport, sendCameraFrame } = createFakeTransport(
      () =>
        new Promise<void>((res) => {
          resolveFrame = res;
        }),
    );

    const bridge = new WebCameraBridge(
      {},
      {
        getUserMedia,
        createVideo: () => video,
        createCanvas: () => canvas,
      },
    );

    bridge.handleRequest(transport, { active: true, w: 320, h: 240 });
    await vi.advanceTimersByTimeAsync(0);

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(sendCameraFrame).toHaveBeenCalledTimes(1);
    const [w1, h1, rgb1] = sendCameraFrame.mock.calls[0]!;
    expect([w1, h1]).toEqual([320, 240]);
    expect(rgb1.byteLength).toBe(320 * 240 * 3);
    expect([rgb1[0], rgb1[1], rgb1[2]]).toEqual([10, 20, 30]);

    // 上一帧尚未完成发送时，后续节拍应受单飞背压跳过，避免堆积。
    await vi.advanceTimersByTimeAsync(200);
    expect(sendCameraFrame).toHaveBeenCalledTimes(1);

    // 尺寸变更时应复用同一 MediaStream 而不重新打开摄像头。
    bridge.handleRequest(transport, { active: true, w: 240, h: 320 });
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    resolveFrame();
    await vi.advanceTimersByTimeAsync(70);
    expect(sendCameraFrame).toHaveBeenCalledTimes(2);
    const [w2, h2] = sendCameraFrame.mock.calls[1]!;
    expect([w2, h2]).toEqual([240, 320]);

    bridge.handleRequest(transport, { active: false, w: 0, h: 0 });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(bridge.isStreaming).toBe(false);
  });

  it('immediately stops tracks if deactivated while getUserMedia is still pending and reports errors cleanly', async () => {
    let resolveGUM!: (s: MediaStream) => void;
    const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>(
      () =>
        new Promise<MediaStream>((res) => {
          resolveGUM = res;
        }),
    );
    const { stream, stop } = createFakeStream();
    const { transport } = createFakeTransport();
    const errors: CameraBridgeErrorKind[] = [];

    const bridge = new WebCameraBridge({ onError: (kind) => errors.push(kind) }, { getUserMedia });

    bridge.handleRequest(transport, { active: true, w: 320, h: 240 });
    bridge.handleRequest(transport, { active: false, w: 0, h: 0 });
    resolveGUM(stream);
    await Promise.resolve();
    await Promise.resolve();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);

    // 权限被拒时上报 denied 而不抛未捕获异常。
    const deniedBridge = new WebCameraBridge(
      { onError: (kind) => errors.push(kind) },
      {
        getUserMedia: vi
          .fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>()
          .mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' })),
      },
    );
    deniedBridge.handleRequest(transport, { active: true, w: 320, h: 240 });
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toEqual(['denied']);
  });

  it('mounts hidden video in DOM before getUserMedia resolves and stops tracks immediately if closed during video.play warmup', async () => {
    let resolvePlay!: () => void;
    const play = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>((res) => {
          resolvePlay = res;
        }),
    );
    const pause = vi.fn<() => void>();
    const remove = vi.fn<() => void>();
    const setAttribute = vi.fn<(k: string, v: string) => void>();
    const addEventListener = vi.fn<(ev: string, cb: () => void) => void>();
    const removeEventListener = vi.fn<(ev: string, cb: () => void) => void>();
    const fakeVideo = {
      muted: false,
      playsInline: false,
      autoplay: false,
      srcObject: null as MediaStream | null,
      readyState: 0,
      videoWidth: 0,
      videoHeight: 0,
      style: { cssText: '' },
      setAttribute,
      addEventListener,
      removeEventListener,
      play,
      pause,
      remove,
    } as unknown as HTMLVideoElement;

    const appendChild = vi.fn<(node: unknown) => void>();
    const origDocument = globalThis.document;
    const origRaf = globalThis.requestAnimationFrame;
    const { canvas } = createFakeCanvasAndVideo(640, 480);

    try {
      globalThis.document = {
        body: { appendChild },
        createElement: (tag: string) => (tag === 'video' ? fakeVideo : canvas),
      } as unknown as Document;
      globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      }) as typeof requestAnimationFrame;

      const { stream, stop } = createFakeStream();
      let resolveGUM!: (s: MediaStream) => void;
      const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>(
        () =>
          new Promise<MediaStream>((res) => {
            resolveGUM = res;
          }),
      );
      const { transport } = createFakeTransport();
      const bridge = new WebCameraBridge({}, { getUserMedia });

      bridge.handleRequest(transport, { active: true, w: 320, h: 240 });
      // 在 getUserMedia 返回前，隐藏 <video> 必须已挂载到 DOM 并带有自动播放属性（WebKitGTK 兼容）。
      expect(appendChild).toHaveBeenCalledWith(fakeVideo);
      expect(setAttribute).toHaveBeenCalledWith('autoplay', '');
      expect(setAttribute).toHaveBeenCalledWith('muted', '');
      expect(setAttribute).toHaveBeenCalledWith('playsinline', '');

      resolveGUM(stream);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(play).toHaveBeenCalledTimes(1);

      // 在 video.play() 预热期间收到关闭指令，必须立刻停掉轨道并移除 DOM 节点，不等 play() 返回。
      bridge.handleRequest(transport, { active: false, w: 0, h: 0 });
      expect(stop).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(removeEventListener).toHaveBeenCalledWith('loadeddata', expect.any(Function));

      resolvePlay();
      await Promise.resolve();
    } finally {
      globalThis.document = origDocument;
      globalThis.requestAnimationFrame = origRaf;
    }
  });
});
