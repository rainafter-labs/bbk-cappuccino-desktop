import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import type { SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';

type FrameListener = (frame: EmuFrameEvent) => void;
type MetricsListener = () => void;

const frameListeners = new Set<FrameListener>();
let latestFrameSnapshot: EmuFrameEvent | null = null;

/**
 * 零 React 重渲染的模拟器 LCD 帧直通总线。
 * // Why: 模拟器以 30~60Hz 推送 240×320 RGB24 帧，若经由 Zustand state 注入 `<App />`，
 * // 会导致整棵桌面 UI 与 3D 组件树每秒全量 Reconcile 数十次；改用独立订阅总线直达 Three.js 纹理控制器。
 */
export function publishEmuFrame(frame: EmuFrameEvent): void {
  latestFrameSnapshot = frame;
  for (const listener of frameListeners) {
    listener(frame);
  }
}

export function subscribeEmuFrames(listener: FrameListener): () => void {
  frameListeners.add(listener);
  if (latestFrameSnapshot) {
    listener(latestFrameSnapshot);
  }
  return () => {
    frameListeners.delete(listener);
  };
}

const metricsListeners = new Set<MetricsListener>();
let latestMetricsSnapshot: SceneBenchmarkMetrics | null = null;
let latestMetricsUpdatedAt = 0;

/**
 * 独立的 3D 性能指标外部存储（仅被打开状态的诊断面板或自动基准 Hook 订阅）。
 * // Why: 防止高频 FPS 指标更新触发 `<App />` 与 `<PhoneBenchScene />` 顶层重渲染。
 */
export function publishSceneMetrics(metrics: SceneBenchmarkMetrics): void {
  latestMetricsSnapshot = metrics;
  latestMetricsUpdatedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  for (const listener of metricsListeners) {
    listener();
  }
}

export function getLatestSceneMetrics(): SceneBenchmarkMetrics | null {
  return latestMetricsSnapshot;
}

export function getLatestMetricsUpdatedAt(): number {
  return latestMetricsUpdatedAt;
}

export function subscribeSceneMetrics(listener: MetricsListener): () => void {
  metricsListeners.add(listener);
  return () => {
    metricsListeners.delete(listener);
  };
}
