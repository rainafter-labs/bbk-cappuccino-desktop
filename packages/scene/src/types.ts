import type * as THREE from 'three';
import type { I518KeyId, I518ManifestV1, I518Variant } from '@bbk-cappuccino/device-i518';
import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import type { QualityTier } from '@/materials/i518Materials';

/** 3D 渲染器实时采集的性能基准指标 */
export interface SceneBenchmarkMetrics {
  avgFps: number;
  p05Fps: number;
  minFps: number;
  drawCalls: number;
  triangles: number;
  webglVersion: string;
  rendererName: string;
  vendorName: string;
}

/** 3D 验证台组件公开入参 */
export interface PhoneBenchSceneProps {
  glbUrl: string;
  manifest: I518ManifestV1;
  variant: I518Variant;
  quality: QualityTier;
  backlight: number;
  latestFrame: EmuFrameEvent | null;
  activePressedKeys?: ReadonlySet<string>;
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
  onMetrics?: (metrics: SceneBenchmarkMetrics) => void;
  onFrameRendered?: (renderedAtMs: number) => void;
  onLoadError?: (err: Error) => void;
  benchmarkSpin?: boolean;
}

/** 单个可交互实体按键及其静止位姿快照 */
export interface KeyTarget {
  keyId: I518KeyId;
  capObj: THREE.Object3D;
  baseObj: THREE.Object3D;
  restCapPos: THREE.Vector3;
  restBasePos: THREE.Vector3;
  restCapRot: THREE.Euler;
  restBaseRot: THREE.Euler;
  mode?: 'angular' | 'rocker_v';
  map?: string[];
}
