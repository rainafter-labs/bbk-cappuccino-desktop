import type { I518Variant, KeymapPresetId } from '@bbk-cappuccino/device-i518';
import {
  getDefaultRenderOptions,
  type CameraInteractionMode,
  type LightingPreset,
  type QualityTier,
  type RenderOptions,
  type SupersampleOption,
} from '@bbk-cappuccino/scene';
import type { AppSettings_Deserialize, AppSettings_Serialize, RenderPreferences_Serialize } from '@/bindings';
import type { LocalePreference } from '@/i18n';
import type { BootPreferencesState, PowerEnvPreferencesState, ThemePreference } from '@/types';

export interface PersistentAppPrefs {
  complianceAccepted: boolean;
  firmwareDir: string | null;
  variant: I518Variant;
  quality: QualityTier;
  renderOptions: RenderOptions;
  cameraMode: CameraInteractionMode;
  lightingPreset: LightingPreset;
  studioBackdrop: boolean;
  showHudHint: boolean;
  gpuPreference: string;
  keymapPreset: KeymapPresetId;
  customKeymap: Record<string, string>;
  locale: LocalePreference;
  theme: ThemePreference;
  masterVolume: number;
  muted: boolean;
  bootOptions: BootPreferencesState;
  powerEnv: PowerEnvPreferencesState;
}

export const DEFAULT_APP_PREFS: PersistentAppPrefs = {
  complianceAccepted: false,
  firmwareDir: null,
  variant: 'White',
  quality: 'high',
  renderOptions: getDefaultRenderOptions('high'),
  cameraMode: 'use',
  lightingPreset: 'studio',
  studioBackdrop: true,
  showHudHint: true,
  gpuPreference: 'auto',
  keymapPreset: 'default',
  customKeymap: {},
  locale: 'system',
  theme: 'system',
  masterVolume: 0.85,
  muted: false,
  bootOptions: {
    skipBootAnim: false,
    virtualSim: true,
    enableNet: false,
    sdDir: null,
  },
  powerEnv: {
    batteryPct: 85,
    charger: false,
    headset: false,
  },
};

function sanitizeSupersample(raw: unknown): SupersampleOption {
  if (raw === '1x' || raw === '1.25x' || raw === '1.5x' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

function sanitizeQuality(raw: unknown): QualityTier {
  if (raw === 'ultra' || raw === 'high' || raw === 'low') {
    return raw;
  }
  return 'high';
}

function sanitizeCameraMode(raw: unknown): CameraInteractionMode {
  if (raw === 'inspect') return 'inspect';
  return 'use';
}

function sanitizeKeymapPreset(raw: unknown): KeymapPresetId {
  if (raw === 'numpad' || raw === 'wasd' || raw === 'custom') return raw;
  return 'default';
}

function sanitizeTheme(raw: unknown): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

function sanitizeLocale(raw: unknown): LocalePreference {
  if (raw === 'zh-CN' || raw === 'en-US' || raw === 'system') return raw;
  return 'system';
}

function sanitizeRenderOptions(
  raw: Partial<RenderPreferences_Serialize> | undefined,
  quality: QualityTier,
): RenderOptions {
  const fallback = getDefaultRenderOptions(quality);
  if (!raw || typeof raw !== 'object') {
    return fallback;
  }
  return {
    hdrOffscreen: typeof raw.hdrOffscreen === 'boolean' ? raw.hdrOffscreen : fallback.hdrOffscreen,
    msaa: typeof raw.msaa === 'boolean' ? raw.msaa : fallback.msaa,
    gtao: typeof raw.gtao === 'boolean' ? raw.gtao : fallback.gtao,
    smaa: typeof raw.smaa === 'boolean' ? raw.smaa : fallback.smaa,
    agxOutput: typeof raw.agxOutput === 'boolean' ? raw.agxOutput : fallback.agxOutput,
    bloom: typeof raw.bloom === 'boolean' ? raw.bloom : fallback.bloom,
    supersample: typeof raw.supersample === 'string' ? sanitizeSupersample(raw.supersample) : fallback.supersample,
  };
}

/** 清洗从 Rust 或浏览器存储恢复的设置，补齐缺失字段与越界值（兼容旧版 `desk` 迁移至 `use`） */
export function sanitizeAppPrefs(raw: Partial<AppSettings_Serialize>): PersistentAppPrefs {
  const variant: I518Variant = raw.variant === 'Black' ? 'Black' : 'White';
  const quality = sanitizeQuality(raw.quality);
  const renderOptions = sanitizeRenderOptions(raw.renderOptions, quality);
  const cameraMode = sanitizeCameraMode(raw.cameraMode);
  const lightingPreset: LightingPreset = raw.lightingPreset === 'warm' ? 'warm' : 'studio';
  const studioBackdrop = raw.studioBackdrop !== false;
  const showHudHint = raw.showHudHint !== false;
  const gpuPreference =
    typeof raw.gpuPreference === 'string' && raw.gpuPreference.trim() ? raw.gpuPreference.trim() : 'auto';
  const keymapPreset = sanitizeKeymapPreset(raw.keymapPreset);
  const customKeymap: Record<string, string> = {};
  if (raw.customKeymap && typeof raw.customKeymap === 'object') {
    for (const [k, v] of Object.entries(raw.customKeymap)) {
      if (typeof v === 'string' && k.trim()) {
        customKeymap[k.trim()] = v;
      }
    }
  }
  const locale = sanitizeLocale(raw.locale);
  const theme = sanitizeTheme(raw.theme);
  const masterVolume =
    typeof raw.masterVolume === 'number' && Number.isFinite(raw.masterVolume)
      ? Math.max(0, Math.min(1, raw.masterVolume))
      : 0.85;

  return {
    complianceAccepted: Boolean(raw.complianceAccepted),
    firmwareDir: typeof raw.firmwareDir === 'string' && raw.firmwareDir.trim() ? raw.firmwareDir.trim() : null,
    variant,
    quality,
    renderOptions,
    cameraMode,
    lightingPreset,
    studioBackdrop,
    showHudHint,
    gpuPreference,
    keymapPreset,
    customKeymap,
    locale,
    theme,
    masterVolume,
    muted: Boolean(raw.muted),
    bootOptions: {
      skipBootAnim: Boolean(raw.bootOptions?.skipBootAnim),
      virtualSim: raw.bootOptions?.virtualSim ?? true,
      enableNet: Boolean(raw.bootOptions?.enableNet),
      sdDir: raw.bootOptions?.sdDir ?? null,
    },
    powerEnv: {
      batteryPct:
        typeof raw.powerEnv?.batteryPct === 'number' && Number.isFinite(raw.powerEnv.batteryPct)
          ? Math.max(5, Math.min(100, Math.round(raw.powerEnv.batteryPct)))
          : 85,
      charger: Boolean(raw.powerEnv?.charger),
      headset: Boolean(raw.powerEnv?.headset),
    },
  };
}

/** 序列化为 Rust `settings_update` DTO */
export function prefsToSettingsDto(prefs: PersistentAppPrefs): AppSettings_Deserialize {
  return {
    complianceAccepted: prefs.complianceAccepted,
    firmwareDir: prefs.firmwareDir,
    variant: prefs.variant,
    quality: prefs.quality,
    renderOptions: {
      hdrOffscreen: prefs.renderOptions.hdrOffscreen,
      msaa: prefs.renderOptions.msaa,
      gtao: prefs.renderOptions.gtao,
      smaa: prefs.renderOptions.smaa,
      agxOutput: prefs.renderOptions.agxOutput,
      bloom: prefs.renderOptions.bloom,
      supersample: prefs.renderOptions.supersample,
    },
    cameraMode: prefs.cameraMode,
    lightingPreset: prefs.lightingPreset,
    studioBackdrop: prefs.studioBackdrop,
    showHudHint: prefs.showHudHint,
    gpuPreference: prefs.gpuPreference,
    keymapPreset: prefs.keymapPreset,
    customKeymap: prefs.customKeymap,
    locale: prefs.locale,
    theme: prefs.theme,
    masterVolume: prefs.masterVolume,
    muted: prefs.muted,
    bootOptions: {
      skipBootAnim: prefs.bootOptions.skipBootAnim,
      virtualSim: prefs.bootOptions.virtualSim,
      enableNet: prefs.bootOptions.enableNet,
      sdDir: prefs.bootOptions.sdDir,
    },
    powerEnv: {
      batteryPct: prefs.powerEnv.batteryPct,
      charger: prefs.powerEnv.charger,
      headset: prefs.powerEnv.headset,
    },
  };
}
