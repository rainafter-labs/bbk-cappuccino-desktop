import { create } from 'zustand';
import type { I518InspectPreset, I518Variant } from '@bbk-cappuccino/device-i518';
import type { CameraInteractionMode, LightingPreset, QualityTier } from '@bbk-cappuccino/scene';
import { type AppSettings_Deserialize, type AppSettings_Serialize, commands } from '@/bindings';
import type { Locale } from '@/i18n';
import type { BootPreferencesState, ToastNotice } from '@/types';

const LOCAL_STORAGE_KEY = 'bbk_cappuccino_settings_v1';

export interface PersistentAppPrefs {
  complianceAccepted: boolean;
  activeFirmwareId: string | null;
  variant: I518Variant;
  quality: QualityTier;
  cameraMode: CameraInteractionMode;
  lightingPreset: LightingPreset;
  locale: Locale;
  masterVolume: number;
  muted: boolean;
  bootOptions: BootPreferencesState;
}

export interface AppStoreState extends PersistentAppPrefs {
  hydrated: boolean;
  wizardOpen: boolean;
  settingsOpen: boolean;
  diagnosticsOpen: boolean;
  cameraPreset: I518InspectPreset;
  cameraViewNonce: number;
  altHintsActive: boolean;
  hoveredKey: string | null;
  toast: ToastNotice | null;

  hydrate: (raw: AppSettings_Serialize) => void;
  hydrateFromBrowserStorage: () => void;
  updatePrefs: (patch: Partial<PersistentAppPrefs>, immediate?: boolean) => void;
  setCameraMode: (mode: CameraInteractionMode) => void;
  jumpCameraPreset: (preset: I518InspectPreset) => void;
  toggleCameraMode: () => void;
  setWizardOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setDiagnosticsOpen: (open: boolean) => void;
  setAltHintsActive: (active: boolean) => void;
  setHoveredKey: (key: string | null) => void;
  showToast: (text: string, tone?: ToastNotice['tone']) => void;
  clearToast: () => void;
}

const DEFAULT_PREFS: PersistentAppPrefs = {
  complianceAccepted: false,
  activeFirmwareId: null,
  variant: 'White',
  quality: 'high',
  cameraMode: 'use',
  lightingPreset: 'studio',
  locale: 'zh-CN',
  masterVolume: 0.85,
  muted: false,
  bootOptions: {
    skipBootAnim: false,
    virtualSim: true,
    enableNet: false,
    sdImg: null,
  },
};

function sanitizePrefs(raw: Partial<AppSettings_Serialize>): PersistentAppPrefs {
  const variant: I518Variant = raw.variant === 'Black' ? 'Black' : 'White';
  const quality: QualityTier = raw.quality === 'ultra' || raw.quality === 'low' ? raw.quality : 'high';
  const cameraMode: CameraInteractionMode = raw.cameraMode === 'inspect' ? 'inspect' : 'use';
  const lightingPreset: LightingPreset = raw.lightingPreset === 'warm' ? 'warm' : 'studio';
  const locale: Locale = raw.locale === 'en-US' ? 'en-US' : 'zh-CN';
  const masterVolume =
    typeof raw.masterVolume === 'number' && Number.isFinite(raw.masterVolume)
      ? Math.max(0, Math.min(1, raw.masterVolume))
      : 0.85;

  return {
    complianceAccepted: Boolean(raw.complianceAccepted),
    activeFirmwareId: raw.activeFirmwareId ?? null,
    variant,
    quality,
    cameraMode,
    lightingPreset,
    locale,
    masterVolume,
    muted: Boolean(raw.muted),
    bootOptions: {
      skipBootAnim: Boolean(raw.bootOptions?.skipBootAnim),
      virtualSim: raw.bootOptions?.virtualSim ?? true,
      enableNet: Boolean(raw.bootOptions?.enableNet),
      sdImg: raw.bootOptions?.sdImg ?? null,
    },
  };
}

function toDto(prefs: PersistentAppPrefs): AppSettings_Deserialize {
  return {
    complianceAccepted: prefs.complianceAccepted,
    activeFirmwareId: prefs.activeFirmwareId,
    variant: prefs.variant,
    quality: prefs.quality,
    cameraMode: prefs.cameraMode,
    lightingPreset: prefs.lightingPreset,
    locale: prefs.locale,
    masterVolume: prefs.masterVolume,
    muted: prefs.muted,
    bootOptions: {
      skipBootAnim: prefs.bootOptions.skipBootAnim,
      virtualSim: prefs.bootOptions.virtualSim,
      enableNet: prefs.bootOptions.enableNet,
      sdImg: prefs.bootOptions.sdImg,
    },
  };
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function persistPrefs(prefs: PersistentAppPrefs, immediate = false): void {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (!isTauri) {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(prefs));
      } catch {
        // 忽略无痕模式下的 localStorage 写入失败
      }
    }
    return;
  }

  const flush = () => {
    void commands.settingsUpdate(toDto(prefs)).catch(() => {});
  };

  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (immediate) {
    flush();
  } else {
    saveTimer = setTimeout(flush, 250);
  }
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  ...DEFAULT_PREFS,
  hydrated: false,
  wizardOpen: false,
  settingsOpen: false,
  diagnosticsOpen: false,
  cameraPreset: 'inspect',
  cameraViewNonce: 0,
  altHintsActive: false,
  hoveredKey: null,
  toast: null,

  hydrate: (raw) => {
    const clean = sanitizePrefs(raw);
    set({ ...clean, hydrated: true });
  },

  hydrateFromBrowserStorage: () => {
    let loaded = DEFAULT_PREFS;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const rawText = window.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (rawText) {
          loaded = sanitizePrefs(JSON.parse(rawText) as Partial<AppSettings_Serialize>);
        }
      } catch {
        loaded = DEFAULT_PREFS;
      }
    }
    set({ ...loaded, hydrated: true });
  },

  updatePrefs: (patch, immediate = false) => {
    const cur = get();
    const next: PersistentAppPrefs = {
      complianceAccepted: patch.complianceAccepted ?? cur.complianceAccepted,
      activeFirmwareId: patch.activeFirmwareId !== undefined ? patch.activeFirmwareId : cur.activeFirmwareId,
      variant: patch.variant ?? cur.variant,
      quality: patch.quality ?? cur.quality,
      cameraMode: patch.cameraMode ?? cur.cameraMode,
      lightingPreset: patch.lightingPreset ?? cur.lightingPreset,
      locale: patch.locale ?? cur.locale,
      masterVolume: patch.masterVolume ?? cur.masterVolume,
      muted: patch.muted ?? cur.muted,
      bootOptions: patch.bootOptions ?? cur.bootOptions,
    };
    set(next);
    persistPrefs(next, immediate);
  },

  setCameraMode: (mode) => {
    get().updatePrefs({ cameraMode: mode });
  },

  jumpCameraPreset: (preset) => {
    if (preset === 'front') {
      set((s) => ({
        cameraPreset: 'front',
        cameraViewNonce: s.cameraViewNonce + 1,
      }));
      get().updatePrefs({ cameraMode: 'use' });
      return;
    }
    set((s) => ({
      cameraPreset: preset,
      cameraViewNonce: s.cameraViewNonce + 1,
    }));
    get().updatePrefs({ cameraMode: 'inspect' });
  },

  toggleCameraMode: () => {
    const nextMode: CameraInteractionMode = get().cameraMode === 'use' ? 'inspect' : 'use';
    set((s) => ({
      cameraPreset: nextMode === 'use' ? 'front' : 'inspect',
      cameraViewNonce: s.cameraViewNonce + 1,
    }));
    get().updatePrefs({ cameraMode: nextMode });
  },

  setWizardOpen: (open) => set({ wizardOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setDiagnosticsOpen: (open) => set({ diagnosticsOpen: open }),
  setAltHintsActive: (active) => set({ altHintsActive: active }),
  setHoveredKey: (key) => set({ hoveredKey: key }),

  showToast: (text, tone = 'info') => {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
    }
    set({ toast: { text, tone } });
    toastTimer = setTimeout(() => {
      set({ toast: null });
      toastTimer = null;
    }, 3200);
  },

  clearToast: () => {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    set({ toast: null });
  },
}));

/** 在非 React 组件或初始化闭包中读取当前应用设置（避免 `use*` 命名触发 Hook lint 误报） */
export function getAppStoreSnapshot(): AppStoreState {
  return useAppStore.getState();
}
