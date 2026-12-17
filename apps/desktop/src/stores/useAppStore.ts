import { createActor } from 'xstate';
import { create } from 'zustand';
import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import {
  type CameraInteractionMode,
  getDefaultRenderOptions,
  type SceneMachineEvent,
  sceneModeToPersistedCameraMode,
  sceneStateMachine,
  type SceneMode,
} from '@bbk-cappuccino/scene';
import { type AppSettings_Serialize, commands } from '@/bindings';
import { type Locale, resolveLocale } from '@/i18n';
import { DEFAULT_APP_PREFS, type PersistentAppPrefs, prefsToSettingsDto, sanitizeAppPrefs } from '@/stores/prefsCodec';
import {
  DEFAULT_SETTINGS_TAB,
  type ResolvedTheme,
  type SettingsTab,
  type ThemePreference,
  type ToastNotice,
} from '@/types';
import { sleep } from '@/utils/timing';

const LOCAL_STORAGE_KEY = 'bbk_cappuccino_settings_v1';

/** 根据用户主题偏好与当前系统深浅色计算实际生效主题 */
export function resolveEffectiveTheme(pref: ThemePreference, systemTheme: ResolvedTheme): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return systemTheme;
}

function detectBrowserInitialSystemTheme(): ResolvedTheme {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

const sceneActor = createActor(sceneStateMachine);
sceneActor.start();

export interface AppStoreState extends PersistentAppPrefs {
  hydrated: boolean;
  hydrating: boolean;
  hydrateError: string | null;
  systemTheme: ResolvedTheme;
  systemLocale: string | null;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  sceneMode: SceneMode;
  perfWarningFps: number | null;
  cameraPreset: I518InspectPreset;
  cameraViewNonce: number;
  altHintsActive: boolean;
  hoveredKey: string | null;
  toast: ToastNotice | null;

  hydrate: (raw: Partial<AppSettings_Serialize>) => void;
  hydrateFromBrowserStorage: () => void;
  ensureHydrated: (isTauriEnv: boolean, options?: { force?: boolean }) => Promise<boolean>;
  updatePrefs: (patch: Partial<PersistentAppPrefs>, immediate?: boolean) => void;
  setSystemTheme: (theme: ResolvedTheme) => void;
  setSystemLocale: (localeTag: string | null) => void;
  clearFirmwareDir: () => void;
  dispatchScene: (event: SceneMachineEvent) => void;
  setCameraMode: (mode: CameraInteractionMode) => void;
  jumpCameraPreset: (preset: I518InspectPreset) => void;
  toggleCameraMode: () => void;
  setPerfWarningFps: (fps: number | null) => void;
  openSettings: (tab?: SettingsTab) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  setAltHintsActive: (active: boolean) => void;
  setHoveredKey: (key: string | null) => void;
  showToast: (text: string, tone?: ToastNotice['tone']) => void;
  clearToast: () => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let hydrateInFlight: Promise<boolean> | null = null;

export function flushAppPrefsNow(prefs: PersistentAppPrefs): Promise<void> {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (!isTauri) {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(prefs));
      } catch {
        // 忽略无痕模式下的 localStorage 写入失败
      }
    }
    return Promise.resolve();
  }
  return commands.settingsUpdate(prefsToSettingsDto(prefs)).then(() => {});
}

function persistPrefs(prefs: PersistentAppPrefs, immediate = false): void {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (!isTauri) {
    void flushAppPrefsNow(prefs);
    return;
  }

  const flush = () => {
    void flushAppPrefsNow(prefs).catch(() => {});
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

function pickPersistentSnapshot(s: PersistentAppPrefs): PersistentAppPrefs {
  return {
    complianceAccepted: s.complianceAccepted,
    firmwareDir: s.firmwareDir,
    variant: s.variant,
    quality: s.quality,
    renderOptions: s.renderOptions,
    cameraMode: s.cameraMode,
    lightingPreset: s.lightingPreset,
    studioBackdrop: s.studioBackdrop,
    showHudHint: s.showHudHint,
    gpuPreference: s.gpuPreference,
    keymapPreset: s.keymapPreset,
    customKeymap: s.customKeymap,
    locale: s.locale,
    theme: s.theme,
    masterVolume: s.masterVolume,
    muted: s.muted,
    bootOptions: s.bootOptions,
    powerEnv: s.powerEnv,
  };
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const syncFromActor = (persistMode: boolean) => {
    const snap = sceneActor.getSnapshot();
    const mode = snap.value as SceneMode;
    const ctx = snap.context;
    const nextCameraMode = sceneModeToPersistedCameraMode(mode);

    set({
      sceneMode: mode,
      cameraPreset: ctx.inspectPreset,
      ...(persistMode ? { cameraMode: nextCameraMode } : {}),
    });

    if (persistMode) {
      persistPrefs(pickPersistentSnapshot(get()), false);
    }
  };

  return {
    ...DEFAULT_APP_PREFS,
    hydrated: false,
    hydrating: false,
    hydrateError: null,
    systemTheme: detectBrowserInitialSystemTheme(),
    systemLocale: null,
    settingsOpen: false,
    settingsTab: DEFAULT_SETTINGS_TAB,
    sceneMode: 'use',
    perfWarningFps: null,
    cameraPreset: 'inspect',
    cameraViewNonce: 0,
    altHintsActive: false,
    hoveredKey: null,
    toast: null,

    hydrate: (raw) => {
      const clean = sanitizeAppPrefs(raw);
      sceneActor.send({ type: 'SYNC_MODE', mode: clean.cameraMode });
      set({
        ...clean,
        sceneMode: clean.cameraMode,
        hydrated: true,
        hydrating: false,
        hydrateError: null,
      });
    },

    hydrateFromBrowserStorage: () => {
      let loaded = DEFAULT_APP_PREFS;
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const rawText = window.localStorage.getItem(LOCAL_STORAGE_KEY);
          if (rawText) {
            loaded = sanitizeAppPrefs(JSON.parse(rawText) as Partial<AppSettings_Serialize>);
          }
        } catch {
          loaded = DEFAULT_APP_PREFS;
        }
      }
      sceneActor.send({ type: 'SYNC_MODE', mode: loaded.cameraMode });
      set({
        ...loaded,
        sceneMode: loaded.cameraMode,
        hydrated: true,
        hydrating: false,
        hydrateError: null,
      });
    },

    ensureHydrated: (isTauriEnv, options) => {
      if (!options?.force && get().hydrated) {
        return Promise.resolve(true);
      }
      if (!isTauriEnv) {
        get().hydrateFromBrowserStorage();
        return Promise.resolve(true);
      }
      if (hydrateInFlight) {
        return hydrateInFlight;
      }

      // Why: 单飞去重并内置一次短退避重试，既避免多处触发重复 IPC，也防止偶发初始化失败导致 `hydrated` 永久锁死。
      set({ hydrating: true, hydrateError: null });
      hydrateInFlight = (async () => {
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const settings = await commands.settingsGet();
            get().hydrate(settings);
            return true;
          } catch (err) {
            lastErr = err;
            if (attempt === 0) {
              await sleep(150);
            }
          }
        }
        set({ hydrating: false, hydrateError: String(lastErr) });
        return false;
      })().finally(() => {
        hydrateInFlight = null;
      });
      return hydrateInFlight;
    },

    updatePrefs: (patch, immediate = false) => {
      const cur = get();
      const nextQuality = patch.quality ?? cur.quality;
      const nextRenderOptions =
        patch.renderOptions !== undefined
          ? patch.renderOptions
          : patch.quality !== undefined
            ? getDefaultRenderOptions(nextQuality)
            : cur.renderOptions;
      const nextCameraMode = patch.cameraMode ?? cur.cameraMode;

      const next: PersistentAppPrefs = {
        ...pickPersistentSnapshot(cur),
        ...patch,
        quality: nextQuality,
        renderOptions: nextRenderOptions,
        cameraMode: nextCameraMode,
      };
      set({
        ...next,
        ...(patch.quality !== undefined ? { perfWarningFps: null } : {}),
      });

      if (patch.cameraMode !== undefined) {
        sceneActor.send({ type: 'SYNC_MODE', mode: patch.cameraMode });
        syncFromActor(false);
      }

      // Why: 仅在完成水合后写盘，避免设置尚未载入时以默认值覆盖磁盘上已持久化的用户配置。
      if (cur.hydrated) {
        persistPrefs(next, immediate);
      }
    },

    setSystemTheme: (systemTheme) => set({ systemTheme }),
    setSystemLocale: (systemLocale) => set({ systemLocale }),

    clearFirmwareDir: () => {
      // Why: 清除固件目录后必须同步撤回合规确认，确保界面回到需要重新同意固件合法持有的状态。
      get().updatePrefs({ firmwareDir: null, complianceAccepted: false }, true);
    },

    dispatchScene: (event) => {
      sceneActor.send(event);
      syncFromActor(true);
    },

    setCameraMode: (mode) => {
      sceneActor.send({ type: 'SYNC_MODE', mode });
      syncFromActor(true);
    },

    jumpCameraPreset: (preset) => {
      if (preset === 'front') {
        set((s) => ({ cameraPreset: 'front', cameraViewNonce: s.cameraViewNonce + 1 }));
        sceneActor.send({ type: 'SYNC_MODE', mode: 'use' });
        syncFromActor(true);
        return;
      }
      set((s) => ({ cameraPreset: preset, cameraViewNonce: s.cameraViewNonce + 1 }));
      sceneActor.send({ type: 'ENTER_INSPECT', preset });
      syncFromActor(true);
    },

    toggleCameraMode: () => {
      const curMode = get().sceneMode;
      if (curMode === 'use' || curMode === 'inspect') {
        sceneActor.send({ type: 'TOGGLE_CAMERA' });
      } else {
        sceneActor.send({ type: 'ENTER_USE' });
      }
      set((s) => ({ cameraViewNonce: s.cameraViewNonce + 1 }));
      syncFromActor(true);
    },

    setPerfWarningFps: (perfWarningFps) => set({ perfWarningFps }),
    openSettings: (tab = DEFAULT_SETTINGS_TAB) => set({ settingsOpen: true, settingsTab: tab }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setSettingsTab: (settingsTab) => set({ settingsTab }),
    setAltHintsActive: (altHintsActive) => set({ altHintsActive }),
    setHoveredKey: (hoveredKey) => set({ hoveredKey }),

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
  };
});

/** 在非 React 组件或初始化闭包中读取当前应用设置（避免 `use*` 命名触发 Hook lint 误报） */
export function getAppStoreSnapshot(): AppStoreState {
  return useAppStore.getState();
}

/** 订阅并解析当前实际生效的界面语言（支持「跟随系统」自动中/英切换） */
export function useResolvedLocale(): Locale {
  const pref = useAppStore((s) => s.locale);
  const systemLocale = useAppStore((s) => s.systemLocale);
  return resolveLocale(pref, systemLocale);
}

/** 在非 React 闭包中读取当前实际生效的界面语言 */
export function getResolvedLocaleSnapshot(): Locale {
  const state = useAppStore.getState();
  return resolveLocale(state.locale, state.systemLocale);
}
