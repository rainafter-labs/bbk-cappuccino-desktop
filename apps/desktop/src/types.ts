import type { BootPreferences_Serialize, RuntimeInfoDto_Serialize } from '@/bindings';

/** Tauri 运行时与 sidecar 启动信息（由 Rust `get_runtime_info` 返回） */
export type RuntimeInfo = RuntimeInfoDto_Serialize;

/** 前端传输通道模式 */
export type TransportMode = 'mock' | 'tauri';

/** 模拟器生命周期阶段 */
export type EmulatorPhase = 'idle' | 'connecting' | 'booting' | 'running' | 'paused' | 'crashed' | 'error';

/** 主题外观偏好（支持跟随系统、浅色与深色模式） */
export type ThemePreference = 'system' | 'light' | 'dark';

/** 实际生效的明暗主题 */
export type ResolvedTheme = 'light' | 'dark';

/** 统一设置弹窗页签标识 */
export type SettingsTab = 'peripherals' | 'firmware' | 'general' | 'display' | 'input' | 'diagnostics';

/** 统一设置弹窗默认页签（对应设置列表首项「电池与外设」） */
export const DEFAULT_SETTINGS_TAB: SettingsTab = 'peripherals';

/** 持久化启动偏好 */
export type BootPreferencesState = BootPreferences_Serialize;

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
