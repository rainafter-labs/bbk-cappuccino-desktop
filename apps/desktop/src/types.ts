/** Tauri 运行时与 sidecar 启动信息（由 Rust `get_runtime_info` 返回） */
export interface RuntimeInfo {
  runtime: string;
  targetTriple: string;
  launch: {
    mode: string;
    program: string;
    args: string[];
    workingDir: string;
    protocolConstraint: string;
    emulatorVersion: string;
    blenderVersion: string;
    blenderManifestConstraint: string;
    defaultFirmwareAvailable: boolean;
    defaultEmulatorToml: string | null;
  };
  sidecarRunning: boolean;
  autoBench: boolean;
}

/** 前端传输通道模式 */
export type TransportMode = 'mock' | 'tauri';

/** 模拟器生命周期阶段 */
export type EmulatorPhase = 'idle' | 'connecting' | 'booting' | 'running' | 'paused' | 'crashed' | 'error';

/** 统一设置弹窗页签标识 */
export type SettingsTab = 'general' | 'display' | 'input' | 'firmware' | 'diagnostics';

/** 持久化启动偏好 */
export interface BootPreferencesState {
  skipBootAnim: boolean;
  virtualSim: boolean;
  enableNet: boolean;
  sdImg: string | null;
}

/** 持久化设备电源与外设状态偏好 */
export interface PowerEnvPreferencesState {
  batteryPct: number;
  charger: boolean;
  headset: boolean;
}

/** 轻量悬浮通知 */
export interface ToastNotice {
  text: string;
  tone: 'info' | 'ok' | 'warn' | 'danger';
}
