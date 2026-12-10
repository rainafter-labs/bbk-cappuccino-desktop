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

/**
 * 90 帧滚动窗口 FPS、帧时间与 WebGL2 异步 GPU 计时采样器（每 500 ms 节流向上汇报一次）。
 * // Why: 从 `useFrame` 内触发（而非组件渲染期间），且使用 `EXT_disjoint_timer_query_webgl2` 异步队列读取，
 * // 避免任何同步 `gl.finish`/`gl.getParameter` 管线阻塞。
 */
export class FpsMetricsTracker {
  private samples: number[] = [];
  private frameTimesMs: number[] = [];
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
    this.frameTimesMs = [];
    this.gpuSamplesMs = [];
    this.fastPathHits = 0;
    this.totalTrackedFrames = 0;
    this.lastFrameTs = 0;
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
  ): void {
    const now = performance.now();
    this.totalTrackedFrames += 1;
    if (usedFastPath) this.fastPathHits += 1;

    if (this.lastFrameTs > 0) {
      const dt = now - this.lastFrameTs;
      if (dt > 0 && dt < 1000) {
        this.frameTimesMs.push(dt);
        this.samples.push(1000 / dt);
        if (this.samples.length > 90) {
          this.samples.shift();
          this.frameTimesMs.shift();
        }
      }
    }
    this.lastFrameTs = now;

    if (!onMetrics || now - this.lastEmitTs < 500) {
      return;
    }
    this.lastEmitTs = now;

    const sorted = [...this.samples].sort((a, b) => a - b);
    const avgFps = sorted.length > 0 ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    const p05Fps = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.05)]! : 0;
    const minFps = sorted.length > 0 ? sorted[0]! : 0;
    const avgFrameMs =
      this.frameTimesMs.length > 0 ? this.frameTimesMs.reduce((a, b) => a + b, 0) / this.frameTimesMs.length : 0;
    const gpuFrameMs =
      this.gpuSamplesMs.length > 0 ? this.gpuSamplesMs.reduce((a, b) => a + b, 0) / this.gpuSamplesMs.length : null;
    const fastPathRatio = this.totalTrackedFrames > 0 ? this.fastPathHits / this.totalTrackedFrames : 0;

    const info = getCachedGlInfo(gl);

    onMetrics({
      avgFps,
      p05Fps,
      minFps,
      avgFrameMs,
      gpuFrameMs,
      fastPathRatio,
      drawCalls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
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
