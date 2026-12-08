import { roundNumber, sleep } from '@/utils/timing';

/** WebAudio 空间音频冒烟检测结果 */
export interface WebAudioSmokeResult {
  ok: boolean;
  state: string;
  sampleRate: number;
  baseLatencyMs: number | null;
  hrtfSupported: boolean;
  error?: string;
}

/** Camera getUserMedia 冒烟检测结果 */
export interface CameraSmokeResult {
  ok: boolean;
  apiAvailable: boolean;
  videoInputCount: number;
  status: 'captured' | 'no_device' | 'denied' | 'api_missing' | 'error';
  resolution?: string;
  errorName?: string;
  errorMessage?: string;
}

/**
 * 验证宿主 WebView 是否支持 WebAudio + HRTF 空间化节点，并短鸣测试音频管线可用性。
 */
export async function runWebAudioSpatialSmoke(): Promise<WebAudioSmokeResult> {
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      ok: false,
      state: 'unsupported',
      sampleRate: 0,
      baseLatencyMs: null,
      hrtfSupported: false,
      error: 'AudioContext constructor unavailable',
    };
  }

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const panner = ctx.createPanner();

    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.positionX.setValueAtTime(0.18, ctx.currentTime);
    panner.positionY.setValueAtTime(0.02, ctx.currentTime);
    panner.positionZ.setValueAtTime(-0.22, ctx.currentTime);

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);

    osc.connect(gain);
    gain.connect(panner);
    panner.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    await sleep(220);

    const result: WebAudioSmokeResult = {
      ok: ctx.state === 'running',
      state: ctx.state,
      sampleRate: ctx.sampleRate,
      baseLatencyMs: typeof ctx.baseLatency === 'number' ? roundNumber(ctx.baseLatency * 1000) : null,
      hrtfSupported: panner.panningModel === 'HRTF',
    };
    await ctx.close();
    return result;
  } catch (err) {
    if (ctx) {
      await ctx.close().catch(() => {});
    }
    return {
      ok: false,
      state: 'error',
      sampleRate: 0,
      baseLatencyMs: null,
      hrtfSupported: false,
      error: (err as Error).message,
    };
  }
}

/**
 * 检测 WebView 内置摄像头枚举与 `getUserMedia` 视频捕获能力。
 * // Why: 无实体摄像头节点同样视为 API 可用（`no_device`），仅权限被拒或接口缺失判为失败。
 */
export async function runGetUserMediaSmoke(): Promise<CameraSmokeResult> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      ok: false,
      apiAvailable: false,
      videoInputCount: 0,
      status: 'api_missing',
      errorMessage: 'navigator.mediaDevices.getUserMedia is not exposed in this WebView',
    };
  }

  let videoInputCount = 0;
  try {
    if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
      const devices = await navigator.mediaDevices.enumerateDevices();
      videoInputCount = devices.filter((d) => d.kind === 'videoinput').length;
    }
  } catch {
    // 授予权限前 enumerateDevices 可能失败，继续尝试直接发起 getUserMedia 探测
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 320 }, height: { ideal: 240 } },
      audio: false,
    });
    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings();
    for (const t of stream.getTracks()) t.stop();
    return {
      ok: true,
      apiAvailable: true,
      videoInputCount: Math.max(videoInputCount, 1),
      status: 'captured',
      resolution: settings?.width && settings?.height ? `${settings.width}x${settings.height}` : 'unknown',
    };
  } catch (err) {
    const domErr = err as DOMException;
    const name = domErr?.name ?? 'Error';
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        ok: true,
        apiAvailable: true,
        videoInputCount,
        status: 'no_device',
        errorName: name,
        errorMessage: domErr.message,
      };
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        ok: false,
        apiAvailable: true,
        videoInputCount,
        status: 'denied',
        errorName: name,
        errorMessage: domErr.message,
      };
    }
    return {
      ok: false,
      apiAvailable: true,
      videoInputCount,
      status: 'error',
      errorName: name,
      errorMessage: domErr?.message ?? String(err),
    };
  }
}
