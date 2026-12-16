import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { QualityTier } from '@/materials/i518Materials';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';

/** 性能预警平均帧率阈值（低于 30 FPS 计入低帧窗口） */
export const PERF_WARNING_FPS_THRESHOLD = 30;
/** 单个统计时间窗口长度（1 秒） */
export const PERF_WARNING_WINDOW_MS = 1000;
/** 需要连续满足低帧的窗口数量（连续 5 秒平均帧率低于 30 FPS 才触发预警） */
export const PERF_WARNING_CONSECUTIVE_WINDOWS = 5;
/** 单帧间隔超过该值视为按需渲染停顿间隙（覆盖 2~29 FPS 真实卡顿，过滤停顿后的首帧跨度） */
export const PERF_IDLE_GAP_THRESHOLD_MS = 750;
/** 单个 1 秒活跃窗口至少需要的连续帧数（支持极低 2~3 FPS 场景仍可被检出） */
const MIN_ACTIVE_FRAMES_PER_WINDOW = 2;

/**
 * 连续活跃 3D 渲染低帧率检测器（纯时间戳状态机，无后台定时器开销）。
 * // Why: `@react-three/drei` 的 `<PerformanceMonitor>` 与无过滤帧间隔统计在 `frameloop="demand"` 下
 * // 会把静止态 20~30Hz 模拟器 LCD 局部快路径刷帧（仅 3 Draw Calls）误判为 GPU 掉帧；
 * // 仅在持续完整 3D 动态渲染且连续 5 秒平均帧率 < 30 FPS 时才发出性能预警。
 */
export class SustainedLowFpsDetector {
  private lastFrameTs = 0;
  private windowElapsedMs = 0;
  private windowFrames = 0;
  private consecutiveLowWindows = 0;
  private lowWindowFpsSum = 0;

  reset(): void {
    this.lastFrameTs = 0;
    this.windowElapsedMs = 0;
    this.windowFrames = 0;
    this.consecutiveLowWindows = 0;
    this.lowWindowFpsSum = 0;
  }

  /**
   * 投喂一帧时间戳与连续 3D 渲染标记：
   * - `isContinuous3dRender = false`（例如静止态 LCD 局部快路径或单帧 UI 切换）：立即重置连续计数避免误报；
   * - 若达到连续 5 秒低帧预警条件，返回连续窗口综合平均帧率（整数）；
   * - 若期间帧率恢复至 >= 30 FPS，返回 `{ recovered: true }` 通知重置防抖；
   * - 其余情况返回 `null`。
   */
  recordFrame(nowMs: number, isContinuous3dRender = true): { degradedFps?: number; recovered?: boolean } | null {
    if (!isContinuous3dRender) {
      this.reset();
      return null;
    }

    if (!Number.isFinite(nowMs) || nowMs <= 0) return null;

    if (this.lastFrameTs <= 0) {
      this.lastFrameTs = nowMs;
      return null;
    }

    const dt = nowMs - this.lastFrameTs;
    this.lastFrameTs = nowMs;

    if (dt <= 0) return null;

    // 超过停顿阈值属于两段独立操作间的空闲跨度，重置连续窗口以免误报
    if (dt >= PERF_IDLE_GAP_THRESHOLD_MS) {
      this.windowElapsedMs = 0;
      this.windowFrames = 0;
      this.consecutiveLowWindows = 0;
      this.lowWindowFpsSum = 0;
      return null;
    }

    this.windowElapsedMs += dt;
    this.windowFrames += 1;

    if (this.windowElapsedMs < PERF_WARNING_WINDOW_MS) {
      return null;
    }

    const avgFps = (this.windowFrames * 1000) / this.windowElapsedMs;
    const enoughFrames = this.windowFrames >= MIN_ACTIVE_FRAMES_PER_WINDOW;
    this.windowElapsedMs = 0;
    this.windowFrames = 0;

    if (enoughFrames && avgFps < PERF_WARNING_FPS_THRESHOLD) {
      this.consecutiveLowWindows += 1;
      this.lowWindowFpsSum += avgFps;
      if (this.consecutiveLowWindows >= PERF_WARNING_CONSECUTIVE_WINDOWS) {
        const sustainedAvg = Math.round(this.lowWindowFpsSum / this.consecutiveLowWindows);
        this.consecutiveLowWindows = 0;
        this.lowWindowFpsSum = 0;
        return { degradedFps: sustainedAvg };
      }
      return null;
    }

    this.consecutiveLowWindows = 0;
    this.lowWindowFpsSum = 0;
    if (avgFps >= PERF_WARNING_FPS_THRESHOLD) {
      return { recovered: true };
    }
    return null;
  }
}

export interface AdaptiveQualityMonitorProps {
  quality: QualityTier;
  onPerfDegrade?: (avgFps: number) => void;
}

/**
 * 连续低帧率自适应守护组件（优先级 2，严格在 SceneRenderPipeline 提交当帧后读取连续渲染标记）。
 * // Why: 仅在非 low 档位、连续完整 3D 动态渲染且连续 5 秒平均帧率低于 30 FPS 时发出温和性能预警，
 * // 彻底排除静止态 LCD 30Hz 快路径、单帧切换或短暂波动的误报。
 */
export function AdaptiveQualityMonitor({ quality, onPerfDegrade }: AdaptiveQualityMonitorProps) {
  const detectorRef = useRef<SustainedLowFpsDetector | null>(null);
  const prevQualityRef = useRef<QualityTier>(quality);
  const lastNotifiedQualityRef = useRef<QualityTier | null>(null);

  useFrame((state) => {
    if (prevQualityRef.current !== quality) {
      prevQualityRef.current = quality;
      detectorRef.current?.reset();
      lastNotifiedQualityRef.current = null;
    }
    if (quality === 'low' || !onPerfDegrade) return;
    if (!detectorRef.current) {
      detectorRef.current = new SustainedLowFpsDetector();
    }
    const coordinator = getSceneCoordinator(state.scene);
    const isContinuous3dRender = !coordinator.lastFrameUsedFastPath && coordinator.lastFrameContinuousRender;
    const result = detectorRef.current.recordFrame(performance.now(), isContinuous3dRender);
    if (!result) return;
    if (result.recovered) {
      lastNotifiedQualityRef.current = null;
      return;
    }
    if (result.degradedFps !== undefined) {
      if (lastNotifiedQualityRef.current === quality) return;
      lastNotifiedQualityRef.current = quality;
      onPerfDegrade(result.degradedFps);
    }
  }, 2);

  return null;
}
