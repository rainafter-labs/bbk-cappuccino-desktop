import { createActor } from 'xstate';
import { create } from 'zustand';
import type { I518InspectPreset } from '@bbk-cappuccino/device-i518';
import {
  type AcrylicPanelTab,
  type CameraInteractionMode,
  type Form2DSection,
  getDefaultRenderOptions,
  type QualityTier,
  type SceneMachineEvent,
  sceneModeToPersistedCameraMode,
  sceneStateMachine,
  type SceneMode,
  type ScreenRect,
} from '@bbk-cappuccino/scene';
import { type AppSettings_Serialize, commands } from '@/bindings';
import { DEFAULT_APP_PREFS, type PersistentAppPrefs, prefsToSettingsDto, sanitizeAppPrefs } from '@/stores/prefsCodec';
import type { ToastNotice } from '@/types';

const LOCAL_STORAGE_KEY = 'bbk_cappuccino_settings_v1';

const sceneActor = createActor(sceneStateMachine);
sceneActor.start();

export interface AppStoreState extends PersistentAppPrefs {
  hydrated: boolean;
  wizardOpen: boolean;
  settingsOpen: boolean;
  diagnosticsOpen: boolean;
  sceneMode: SceneMode;
  activePanelTab: AcrylicPanelTab;
  activeFormSection: Form2DSection;
  flipSourceRect: ScreenRect | null;
  last3dQuality: Exclude<QualityTier, 'classic2d'>;
  lampTiltDeg: number;
  perfWarningFps: number | null;
  cameraPreset: I518InspectPreset;
  cameraViewNonce: number;
  altHintsActive: boolean;
  hoveredKey: string | null;
  toast: ToastNotice | null;

  hydrate: (raw: Partial<AppSettings_Serialize>) => void;
  hydrateFromBrowserStorage: () => void;
  updatePrefs: (patch: Partial<PersistentAppPrefs>, immediate?: boolean) => void;
  dispatchScene: (event: SceneMachineEvent) => void;
  setCameraMode: (mode: CameraInteractionMode) => void;
  jumpCameraPreset: (preset: I518InspectPreset) => void;
  toggleCameraMode: () => void;
  togglePanelMode: () => void;
  openForm2D: (section: Form2DSection) => void;
  closeForm2D: () => void;
  setFlipSourceRect: (rect: ScreenRect | null) => void;
  setLampTiltDeg: (deg: number) => void;
  setPerfWarningFps: (fps: number | null) => void;
  setWizardOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setDiagnosticsOpen: (open: boolean) => void;
  setAltHintsActive: (active: boolean) => void;
  setHoveredKey: (key: string | null) => void;
  showToast: (text: string, tone?: ToastNotice['tone']) => void;
  clearToast: () => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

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
    activeFirmwareId: s.activeFirmwareId,
    variant: s.variant,
    quality: s.quality,
    renderOptions: s.renderOptions,
    cameraMode: s.cameraMode,
    lightingPreset: s.lightingPreset,
    sceneTimeHours: s.sceneTimeHours,
    followSystemClock: s.followSystemClock,
    lampEnabled: s.lampEnabled,
    gpuPreference: s.gpuPreference,
    keymapPreset: s.keymapPreset,
    customKeymap: s.customKeymap,
    locale: s.locale,
    masterVolume: s.masterVolume,
    muted: s.muted,
    bootOptions: s.bootOptions,
  };
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const syncFromActor = (persistMode: boolean) => {
    const snap = sceneActor.getSnapshot();
    const mode = snap.value as SceneMode;
    const ctx = snap.context;
    const cur = get();

    // 若从 classic2d 离开且当前画质停留在 classic2d，则恢复上一次有效的 3D 画质档位
    let nextQualityPatch: Partial<PersistentAppPrefs> = {};
    if (mode === 'classic2d' && cur.quality !== 'classic2d') {
      nextQualityPatch = { quality: 'classic2d', renderOptions: getDefaultRenderOptions('classic2d') };
    } else if (mode !== 'classic2d' && mode !== 'onboarding' && mode !== 'form2d' && cur.quality === 'classic2d') {
      nextQualityPatch = { quality: cur.last3dQuality, renderOptions: getDefaultRenderOptions(cur.last3dQuality) };
    }

    const nextCameraMode = sceneModeToPersistedCameraMode(mode);
    set({
      sceneMode: mode,
      activePanelTab: ctx.activePanelTab,
      activeFormSection: ctx.activeFormSection,
      cameraPreset: ctx.inspectPreset,
      ...(persistMode ? { cameraMode: nextCameraMode } : {}),
      ...nextQualityPatch,
    });

    if (persistMode || Object.keys(nextQualityPatch).length > 0) {
      persistPrefs(pickPersistentSnapshot(get()), false);
    }
  };

  return {
    ...DEFAULT_APP_PREFS,
    hydrated: false,
    wizardOpen: false,
    settingsOpen: false,
    diagnosticsOpen: false,
    sceneMode: 'desk',
    activePanelTab: 'run',
    activeFormSection: 'settings',
    flipSourceRect: null,
    last3dQuality: 'high',
    lampTiltDeg: 0,
    perfWarningFps: null,
    cameraPreset: 'inspect',
    cameraViewNonce: 0,
    altHintsActive: false,
    hoveredKey: null,
    toast: null,

    hydrate: (raw) => {
      const clean = sanitizeAppPrefs(raw);
      const nextMode: SceneMode =
        clean.quality === 'classic2d' || clean.cameraMode === 'classic2d' ? 'classic2d' : clean.cameraMode;
      sceneActor.send({ type: 'SYNC_MODE', mode: nextMode });
      set({
        ...clean,
        sceneMode: nextMode,
        last3dQuality: clean.quality === 'classic2d' ? 'high' : clean.quality,
        hydrated: true,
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
      const nextMode: SceneMode =
        loaded.quality === 'classic2d' || loaded.cameraMode === 'classic2d' ? 'classic2d' : loaded.cameraMode;
      sceneActor.send({ type: 'SYNC_MODE', mode: nextMode });
      set({
        ...loaded,
        sceneMode: nextMode,
        last3dQuality: loaded.quality === 'classic2d' ? 'high' : loaded.quality,
        hydrated: true,
      });
    },

    updatePrefs: (patch, immediate = false) => {
      const cur = get();
      const nextQuality = patch.quality ?? cur.quality;
      const nextLast3d = nextQuality !== 'classic2d' ? nextQuality : cur.last3dQuality;
      const nextRenderOptions =
        patch.renderOptions !== undefined
          ? patch.renderOptions
          : patch.quality !== undefined
            ? getDefaultRenderOptions(nextQuality)
            : cur.renderOptions;

      let nextCameraMode = patch.cameraMode ?? cur.cameraMode;
      if (patch.quality === 'classic2d') {
        nextCameraMode = 'classic2d';
      } else if (patch.quality !== undefined && cur.sceneMode === 'classic2d') {
        nextCameraMode = 'desk';
      }

      const next: PersistentAppPrefs = {
        ...pickPersistentSnapshot(cur),
        ...patch,
        quality: nextQuality,
        renderOptions: nextRenderOptions,
        cameraMode: nextCameraMode,
      };
      set({
        ...next,
        last3dQuality: nextLast3d,
        ...(patch.quality !== undefined && patch.quality !== 'classic2d' ? { perfWarningFps: null } : {}),
      });

      if (patch.quality === 'classic2d' || nextCameraMode === 'classic2d') {
        sceneActor.send({ type: 'SET_CLASSIC_2D' });
        syncFromActor(false);
      } else if (patch.quality !== undefined && cur.sceneMode === 'classic2d') {
        sceneActor.send({ type: 'EXIT_CLASSIC_2D', target: 'desk' });
        syncFromActor(false);
      } else if (patch.cameraMode !== undefined) {
        sceneActor.send({ type: 'SYNC_MODE', mode: patch.cameraMode });
        syncFromActor(false);
      }

      persistPrefs(next, immediate);
    },

    dispatchScene: (event) => {
      sceneActor.send(event);
      syncFromActor(true);
    },

    setCameraMode: (mode) => {
      if (mode === 'classic2d') {
        sceneActor.send({ type: 'SET_CLASSIC_2D' });
      } else {
        sceneActor.send({ type: 'SYNC_MODE', mode });
      }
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
      if (curMode === 'desk') {
        sceneActor.send({ type: 'PICK_UP_PHONE' });
      } else if (curMode === 'use' || curMode === 'inspect') {
        sceneActor.send({ type: 'TOGGLE_CAMERA' });
      } else {
        sceneActor.send({ type: 'PICK_UP_PHONE' });
      }
      set((s) => ({ cameraViewNonce: s.cameraViewNonce + 1 }));
      syncFromActor(true);
    },

    togglePanelMode: () => {
      const cur = get();
      if (cur.sceneMode === 'panel' || cur.sceneMode === 'form2d') {
        sceneActor.send({ type: 'CLOSE_PANEL' });
      } else {
        sceneActor.send({ type: 'OPEN_PANEL' });
      }
      syncFromActor(false);
    },

    openForm2D: (section) => {
      sceneActor.send({ type: 'OPEN_FORM2D', section });
      syncFromActor(false);
    },

    closeForm2D: () => {
      sceneActor.send({ type: 'CLOSE_FORM2D' });
      syncFromActor(false);
    },

    setFlipSourceRect: (flipSourceRect) => set({ flipSourceRect }),
    setLampTiltDeg: (lampTiltDeg) => set({ lampTiltDeg }),
    setPerfWarningFps: (perfWarningFps) => set({ perfWarningFps }),
    setWizardOpen: (wizardOpen) => set({ wizardOpen }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setDiagnosticsOpen: (diagnosticsOpen) => set({ diagnosticsOpen }),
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
