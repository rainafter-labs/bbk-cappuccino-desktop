import type * as THREE from 'three';
import type { I518InspectPreset, I518KeyId, I518ManifestV1, I518Variant } from '@bbk-cappuccino/device-i518';
import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import type { QualityTier } from '@/materials/i518Materials';
import type { ScissorRect } from '@/pipeline/renderCoordinator';
import type { RenderOptions } from '@/renderOptions';

/** 持久化镜头交互模式：棚拍正面使用 / 360° 检视 */
export type CameraInteractionMode = 'use' | 'inspect';

/** 精简 3 态 3D 场景交互状态 */
export type SceneMode = 'onboarding' | 'use' | 'inspect';

/** 传递给 WebGLRenderer 的 GPU 功耗/适配器偏好 */
export type GpuPowerPreference = 'default' | 'low-power' | 'high-performance';

/** 棚拍灯光氛围预设 */
export type LightingPreset = 'studio' | 'warm';

/** 棚拍舞台明暗主题 */
export type StudioTheme = 'light' | 'dark';

/** 3D 渲染器实时采集的性能基准指标 */
export interface SceneBenchmarkMetrics {
  avgFps: number;
  p05Fps: number;
  minFps: number;
  avgFrameMs?: number;
  gpuFrameMs?: number | null;
  fastPathRatio?: number;
  drawCalls: number;
  triangles: number;
  webglVersion: string;
  rendererName: string;
  vendorName: string;
}

/** 帧直通订阅函数（绕过 React state 重渲染直达 3D LCD 纹理控制器） */
export type FrameSubscribeFn = (listener: (frame: EmuFrameEvent) => void) => () => void;

/** 3D 可玩机模与 Blender 同源高级棚拍场景公开入参 */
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
  studioBackdrop?: boolean;
  theme?: StudioTheme;
  cameraMode?: CameraInteractionMode;
  sceneMode?: SceneMode;
  gpuPowerPreference?: GpuPowerPreference;
  locale?: 'zh-CN' | 'en-US';
  cameraPreset?: I518InspectPreset;
  cameraViewNonce?: number;
  showKeyHints?: boolean;
  latestFrame?: EmuFrameEvent | null;
  subscribeFrames?: FrameSubscribeFn;
  activePressedKeys?: ReadonlySet<string>;
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
  onCameraModeChange?: (mode: CameraInteractionMode) => void;
  onSceneModeChange?: (mode: SceneMode) => void;
  onPerfDegrade?: (avgFps: number) => void;
  onHoveredKeyChange?: (semanticKey: string | null) => void;
  onMetrics?: (metrics: SceneBenchmarkMetrics) => void;
  onFrameRendered?: (renderedAtMs: number) => void;
  /** 在默认帧缓冲交换前同步取样。变化区域使用 WebGL 左下角原点的物理像素，null 表示全帧。 */
  onBackdropFrame?: (
    source: HTMLCanvasElement,
    mirror: HTMLCanvasElement,
    damage: ScissorRect | null,
    requestFull: () => void,
  ) => boolean;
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
