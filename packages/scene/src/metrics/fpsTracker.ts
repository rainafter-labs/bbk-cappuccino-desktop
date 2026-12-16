import type * as THREE from 'three';
import type { SceneBenchmarkMetrics } from '@/types';

interface CachedGlInfo {
  webglVersion: string;
  rendererName: string;
  vendorName: string;
}

interface DisjointTimerQueryExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

const glInfoCache = new WeakMap<THREE.WebGLRenderer, CachedGlInfo>();

function getCachedGlInfo(gl: THREE.WebGLRenderer): CachedGlInfo {
  const cached = glInfoCache.get(gl);
  if (cached) return cached;
  // Why: `gl.getParameter(RENDERER/VENDOR/VERSION)` 为同步驱动查询，在热路径周期调用易引发 GPU 管线隐式同步；
  // 这些静态驱动字符串在上下文生命周期内恒定，按 WebGLRenderer 实例一次性缓存即可彻底消除 Stall。
  const ctx = gl.getContext();
  const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
  const info: CachedGlInfo = {
    rendererName: dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(ctx.getParameter(ctx.RENDERER)),
    vendorName: dbg ? String(ctx.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) : String(ctx.getParameter(ctx.VENDOR)),
    webglVersion: String(ctx.getParameter(ctx.VERSION)),
  };
  glInfoCache.set(gl, info);
  return info;
}

interface FrameSample {
  ts: number;
  fps: number;
  frameMs: number;
}

export interface FrameRenderCountOverride {
  drawCalls: number;
  triangles: number;
}

const METRICS_WINDOW_MS = 2500;
const METRICS_MAX_SAMPLES = 150;
const METRICS_EMIT_INTERVAL_MS = 400;

/**
 * 基于时间滑动窗口（2.5 秒）的实时 FPS、帧时间与 WebGL2 异步 GPU 计时采样器（每 400 ms 节流向上汇报一次）。
 * // Why: 采用带时间戳的短窗口自动淘汰过期历史帧，避免按需渲染停顿前的历史低帧长期粘滞；
 * // 同时使用 `EXT_disjoint_timer_query_webgl2` 异步队列读取，避免任何同步管线阻塞。
 */
export class FpsMetricsTracker {
  private samples: FrameSample[] = [];
  private gpuSamplesMs: number[] = [];
  private pendingQueries: WebGLQuery[] = [];
  private activeQuery: WebGLQuery | null = null;
  private timerExtChecked = false;
  private timerExt: DisjointTimerQueryExt | null = null;
  private fastPathHits = 0;
  private totalTrackedFrames = 0;
  private lastFrameTs = 0;
  private lastEmitTs = 0;

  /** 清空历史采样（用于切换画质档位后重新统计稳定帧率） */
  reset(): void {
    this.samples = [];
    this.gpuSamplesMs = [];
    this.fastPathHits = 0;
    this.totalTrackedFrames = 0;
    this.lastFrameTs = 0;
    this.lastEmitTs = 0;
  }

  /** 在单帧渲染开始前启动异步 WebGL2 GPU 耗时查询（不支持扩展时自动静默跳过） */
  beginGpuQuery(gl: THREE.WebGLRenderer): void {
    const ctx = gl.getContext();
    if (!(ctx instanceof WebGL2RenderingContext)) return;
    if (!this.timerExtChecked) {
      this.timerExtChecked = true;
      this.timerExt = ctx.getExtension('EXT_disjoint_timer_query_webgl2') as DisjointTimerQueryExt | null;
    }
    if (!this.timerExt || this.activeQuery || this.pendingQueries.length >= 6) return;
    const query = ctx.createQuery();
    if (!query) return;
    ctx.beginQuery(this.timerExt.TIME_ELAPSED_EXT, query);
    this.activeQuery = query;
  }

  /** 在单帧渲染完成后结束异步 GPU 查询并回收已就绪的历史耗时 */
  endGpuQuery(gl: THREE.WebGLRenderer): void {
    const ctx = gl.getContext();
    if (!(ctx instanceof WebGL2RenderingContext) || !this.timerExt) return;
    if (this.activeQuery) {
      ctx.endQuery(this.timerExt.TIME_ELAPSED_EXT);
      this.pendingQueries.push(this.activeQuery);
      this.activeQuery = null;
    }
    this.pollGpuQueries(ctx, this.timerExt);
  }

  private pollGpuQueries(ctx: WebGL2RenderingContext, ext: DisjointTimerQueryExt): void {
    if (this.pendingQueries.length === 0) return;
    const disjoint = Boolean(ctx.getParameter(ext.GPU_DISJOINT_EXT));
    while (this.pendingQueries.length > 0) {
      const oldest = this.pendingQueries[0]!;
      const available = Boolean(ctx.getQueryParameter(oldest, ctx.QUERY_RESULT_AVAILABLE));
      if (!available) break;
      this.pendingQueries.shift();
      if (!disjoint) {
        const ns = Number(ctx.getQueryParameter(oldest, ctx.QUERY_RESULT));
        if (Number.isFinite(ns) && ns > 0) {
          this.gpuSamplesMs.push(ns / 1e6);
          if (this.gpuSamplesMs.length > 60) this.gpuSamplesMs.shift();
        }
      }
      ctx.deleteQuery(oldest);
    }
  }

  /** 在每帧回调中记录帧间隔、快路径命中状态并按周期输出指标 */
  recordFrame(
    gl: THREE.WebGLRenderer,
    onMetrics?: (metrics: SceneBenchmarkMetrics) => void,
    usedFastPath = false,
    renderCounts?: FrameRenderCountOverride,
    now = performance.now(),
  ): void {
    this.totalTrackedFrames += 1;
    if (usedFastPath) this.fastPathHits += 1;

    if (this.lastFrameTs > 0) {
      const dt = now - this.lastFrameTs;
      // Why: frameloop="demand" 静止停顿间隔（>= 500ms）属于按需节能休眠而非掉帧，忽略该跨度避免污染实时帧率与 minFps。
      if (dt > 0 && dt < 500) {
        this.samples.push({ ts: now, fps: 1000 / dt, frameMs: dt });
        if (this.samples.length > METRICS_MAX_SAMPLES) {
          this.samples.shift();
        }
      }
    }
    this.lastFrameTs = now;

    const cutoff = now - METRICS_WINDOW_MS;
    while (this.samples.length > 0 && this.samples[0]!.ts < cutoff) {
      this.samples.shift();
    }

    if (!onMetrics || (this.lastEmitTs > 0 && now - this.lastEmitTs < METRICS_EMIT_INTERVAL_MS)) {
      return;
    }
    this.lastEmitTs = now;

    const sortedFps = this.samples.map((s) => s.fps).sort((a, b) => a - b);
    const avgFps = sortedFps.length > 0 ? sortedFps.reduce((a, b) => a + b, 0) / sortedFps.length : 0;
    const p05Fps = sortedFps.length > 0 ? sortedFps[Math.floor(sortedFps.length * 0.05)]! : 0;
    const minFps = sortedFps.length > 0 ? sortedFps[0]! : 0;
    const avgFrameMs =
      this.samples.length > 0 ? this.samples.reduce((a, b) => a + b.frameMs, 0) / this.samples.length : 0;
    const gpuFrameMs =
      this.gpuSamplesMs.length > 0 ? this.gpuSamplesMs.reduce((a, b) => a + b, 0) / this.gpuSamplesMs.length : null;
    const fastPathRatio = this.totalTrackedFrames > 0 ? this.fastPathHits / this.totalTrackedFrames : 0;

    const info = getCachedGlInfo(gl);
    const drawCalls = renderCounts && renderCounts.drawCalls > 0 ? renderCounts.drawCalls : gl.info.render.calls;
    const triangles = renderCounts && renderCounts.triangles > 0 ? renderCounts.triangles : gl.info.render.triangles;

    onMetrics({
      avgFps,
      p05Fps,
      minFps,
      avgFrameMs,
      gpuFrameMs,
      fastPathRatio,
      drawCalls,
      triangles,
      webglVersion: info.webglVersion,
      rendererName: info.rendererName,
      vendorName: info.vendorName,
    });
  }

  /** 释放挂起的 WebGLQuery 避免上下文泄漏 */
  dispose(gl: THREE.WebGLRenderer): void {
    const ctx = gl.getContext();
    if (!(ctx instanceof WebGL2RenderingContext)) return;
    if (this.activeQuery) {
      ctx.deleteQuery(this.activeQuery);
      this.activeQuery = null;
    }
    for (const q of this.pendingQueries) {
      ctx.deleteQuery(q);
    }
    this.pendingQueries.length = 0;
  }
}
