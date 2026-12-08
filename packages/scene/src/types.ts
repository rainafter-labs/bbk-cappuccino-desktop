import type * as THREE from 'three';
import type {
  I518InspectPreset,
  I518KeyId,
  I518ManifestV1,
  I518Variant,
  KeymapPresetId,
} from '@bbk-cappuccino/device-i518';
import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import type { QualityTier } from '@/materials/i518Materials';
import type { RenderOptions } from '@/renderOptions';

/** 持久化镜头交互模式：2009 书桌全局 / 拿起使用 / 360° 检视 / 经典 2D */
export type CameraInteractionMode = 'desk' | 'use' | 'inspect' | 'classic2d';

/** 完整 7 态 3D 场景交互状态 */
export type SceneMode = 'onboarding' | 'desk' | 'use' | 'inspect' | 'panel' | 'form2d' | 'classic2d';

/** 磨砂亚克力 3D 控制立牌标签页 */
export type AcrylicPanelTab = 'run' | 'storage' | 'camera' | 'power' | 'network' | 'scene' | 'keymap';

/** FLIP 展平后 2D DOM 表单面板分区 */
export type Form2DSection = 'keymap' | 'firmware' | 'settings' | 'diagnostics';

/** 传递给 WebGLRenderer 的 GPU 功耗/适配器偏好 */
export type GpuPowerPreference = 'default' | 'low-power' | 'high-performance';

/** 桌面立牌投影到浏览器视口的屏幕矩形（像素单位） */
export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 基础工作室光照氛围预设（无书桌模式兼容） */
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

/** 书桌场景与 3D 亚克力控制面板共享的运行态快照 */
export interface DeskInteractiveState {
  sceneTimeHours: number;
  followSystemClock: boolean;
  lampEnabled: boolean;
  lampTiltDeg: number;
  chargerConnected: boolean;
  headsetConnected: boolean;
  batteryPct: number;
  sdMounted: boolean;
  sdImageLabel: string | null;
  cameraActive: boolean;
  phase: 'idle' | 'connecting' | 'booting' | 'running' | 'paused' | 'crashed' | 'error';
  speed: number;
  sidecarBooted: boolean;
  enableNet: boolean;
  virtualSim: boolean;
  variant: I518Variant;
  keymapPreset: KeymapPresetId;
  gpuMultiAdapterCount: number;
  gpuNeedsRestart: boolean;
}

/** 3D 立牌与书桌拟物道具可触发的业务动作回调 */
export interface ScenePanelActions {
  onPowerOrBoot: () => void;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
  onSetSpeed: (speed: number) => void;
  onScreenshot: () => void;
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  onToggleSd: (slotIndex?: number) => void;
  onPickSdImage: () => void;
  onTimeChange: (hours: number) => void;
  onFollowSystemClockChange: (follow: boolean) => void;
  onLampToggle: () => void;
  onLampTiltChange: (deg: number) => void;
  onVariantChange: (variant: I518Variant) => void;
  onQualityChange: (quality: QualityTier) => void;
  onToggleBootFlag: (key: 'enableNet' | 'virtualSim', val: boolean) => void;
  onOpenForm2D: (section: Form2DSection) => void;
  onSelectPanelTab: (tab: AcrylicPanelTab) => void;
  onExitPanel: () => void;
}

/** 3D 可玩机模与 2009 靠窗书桌场景公开入参 */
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
  sceneMode?: SceneMode;
  deskGlbUrl?: string;
  deskAssetBaseUrl?: string;
  sceneTimeHours?: number;
  lampEnabled?: boolean;
  lampTiltDeg?: number;
  gpuPowerPreference?: GpuPowerPreference;
  activePanelTab?: AcrylicPanelTab;
  deskState?: DeskInteractiveState;
  panelActions?: ScenePanelActions;
  locale?: 'zh-CN' | 'en-US';
  cameraPreset?: I518InspectPreset;
  cameraViewNonce?: number;
  showKeyHints?: boolean;
  latestFrame: EmuFrameEvent | null;
  activePressedKeys?: ReadonlySet<string>;
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
  onCameraModeChange?: (mode: CameraInteractionMode) => void;
  onSceneModeChange?: (mode: SceneMode) => void;
  onPhoneClickInDesk?: () => void;
  onDeskDoubleClick?: () => void;
  onPanelScreenRect?: (rect: ScreenRect | null) => void;
  onPerfDegrade?: (avgFps: number) => void;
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
