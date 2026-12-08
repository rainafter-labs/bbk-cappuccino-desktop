import type * as THREE from 'three';
import type { SceneBenchmarkMetrics } from '@/types';

/**
 * 90 帧滚动窗口 FPS 与 WebGL 渲染计数器采样器（每 500 ms 节流向上汇报一次）。
 * // Why: 从 `useFrame` 内触发（而非组件渲染期间），避免 React 渲染阶段读取不纯时间函数。
 */
export class FpsMetricsTracker {
  private samples: number[] = [];
  private lastFrameTs = 0;
  private lastEmitTs = 0;

  /** 清空历史采样（用于切换画质档位后重新统计稳定帧率） */
  reset(): void {
    this.samples = [];
  }

  /** 在每帧回调中记录帧间隔并按周期输出指标 */
  recordFrame(gl: THREE.WebGLRenderer, onMetrics?: (metrics: SceneBenchmarkMetrics) => void): void {
    const now = performance.now();
    if (this.lastFrameTs > 0) {
      const dt = now - this.lastFrameTs;
      if (dt > 0 && dt < 1000) {
        this.samples.push(1000 / dt);
        if (this.samples.length > 90) this.samples.shift();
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

    const ctx = gl.getContext();
    const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
    const rendererName = dbg
      ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(ctx.getParameter(ctx.RENDERER));
    const vendorName = dbg ? String(ctx.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) : String(ctx.getParameter(ctx.VENDOR));
    const webglVersion = String(ctx.getParameter(ctx.VERSION));

    onMetrics({
      avgFps,
      p05Fps,
      minFps,
      drawCalls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      webglVersion,
      rendererName,
      vendorName,
    });
  }
}
