import type * as THREE from 'three';
import type { I518InspectPreset, I518KeyId, I518ManifestV1, I518Variant } from '@bbk-cappuccino/device-i518';
import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import type { QualityTier } from '@/materials/i518Materials';
import type { RenderOptions } from '@/renderOptions';

/** 镜头交互模式：正对使用（Use）与 360° 自由检视（Inspect） */
export type CameraInteractionMode = 'use' | 'inspect';

/** 基础工作室光照氛围预设 */
export type LightingPreset = 'studio' | 'warm';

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

/** 3D 可玩机模与验证台组件公开入参 */
export interface PhoneBenchSceneProps {
  glbUrl: string;
  manifest: I518ManifestV1;
  variant: I518Variant;
  quality: QualityTier;
  renderOptions?: RenderOptions;
  backlight: number;
  keypadLed?: number;
  vibrator?: boolean;
  screenPowered?: boolean;
  lightingPreset?: LightingPreset;
  cameraMode?: CameraInteractionMode;
  cameraPreset?: I518InspectPreset;
  cameraViewNonce?: number;
  showKeyHints?: boolean;
  latestFrame: EmuFrameEvent | null;
  activePressedKeys?: ReadonlySet<string>;
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
  onCameraModeChange?: (mode: CameraInteractionMode) => void;
  onHoveredKeyChange?: (semanticKey: string | null) => void;
  onMetrics?: (metrics: SceneBenchmarkMetrics) => void;
  onFrameRendered?: (renderedAtMs: number) => void;
  onLoadError?: (err: Error) => void;
  benchmarkSpin?: boolean;
}

/** 单个可交互实体按键及其静止位姿与提示位置 */
export interface KeyTarget {
  keyId: I518KeyId;
  capObj: THREE.Object3D;
  baseObj: THREE.Object3D;
  restCapPos: THREE.Vector3;
  restBasePos: THREE.Vector3;
  restCapRot: THREE.Euler;
  restBaseRot: THREE.Euler;
  hintLocalPos: THREE.Vector3;
  mode?: 'angular' | 'rocker_v';
  map?: string[];
}
