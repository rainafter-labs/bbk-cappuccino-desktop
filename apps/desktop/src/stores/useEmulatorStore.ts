import { create } from 'zustand';
import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import type { FirmwareProfileDto_Serialize, GpuStatusDto_Serialize } from '@/bindings';
import type { EmulatorPhase, RuntimeInfo, TransportMode } from '@/types';

export interface EmulatorStoreState {
  transportMode: TransportMode;
  phase: EmulatorPhase;
  sidecarConnected: boolean;
  sidecarBooted: boolean;
  milestones: string[];
  speed: number;
  backlight: number;
  keypadLed: number;
  vibrator: boolean;
  batteryPct: number;
  chargerConnected: boolean;
  headsetConnected: boolean;
  sdMounted: boolean;
  sdImage: string | null;
  sdRequiresReset: boolean;
  cameraActive: boolean;
  gpuStatus: GpuStatusDto_Serialize | null;
  latestFrame: EmuFrameEvent | null;
  pressedKeys: Set<string>;
  statsText: string;
  pingRttMs: number | null;
  keyLatencyMs: number | null;
  logs: string[];
  crashDetail: string | null;
  lastError: string | null;
  loadError: string | null;
  runtimeInfo: RuntimeInfo | null;
  firmwareProfiles: FirmwareProfileDto_Serialize[];
  localDefaultFirmwareDir: string | null;

  setTransportMode: (mode: TransportMode) => void;
  setPhase: (phase: EmulatorPhase) => void;
  setSidecarConnected: (connected: boolean) => void;
  setSidecarBooted: (booted: boolean) => void;
  pushMilestone: (name: string) => void;
  resetMilestones: () => void;
  setSpeed: (speed: number) => void;
  setDeviceState: (backlight: number, keypadLed: number, vibrator: boolean) => void;
  setPowerEnvState: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  setStorageState: (sdMounted: boolean, sdImage: string | null, sdRequiresReset: boolean) => void;
  setCameraActive: (active: boolean) => void;
  setGpuStatus: (status: GpuStatusDto_Serialize | null) => void;
  setLatestFrame: (frame: EmuFrameEvent | null) => void;
  setKeyPressed: (key: string, down: boolean) => void;
  clearPressedKeys: () => void;
  setStatsText: (text: string) => void;
  setPingRttMs: (rtt: number | null) => void;
  setKeyLatencyMs: (ms: number | null) => void;
  appendLog: (line: string) => void;
  setCrashDetail: (detail: string | null) => void;
  setLastError: (err: string | null) => void;
  setLoadError: (err: string | null) => void;
  setRuntimeInfo: (info: RuntimeInfo | null) => void;
  setFirmwareProfiles: (profiles: FirmwareProfileDto_Serialize[]) => void;
  setLocalDefaultFirmwareDir: (dir: string | null) => void;
}

const isTauriDefault = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const useEmulatorStore = create<EmulatorStoreState>((set) => ({
  transportMode: isTauriDefault ? 'tauri' : 'mock',
  phase: 'idle',
  sidecarConnected: false,
  sidecarBooted: false,
  milestones: [],
  speed: 1,
  backlight: 1.0,
  keypadLed: 0.0,
  vibrator: false,
  batteryPct: 85,
  chargerConnected: false,
  headsetConnected: false,
  sdMounted: false,
  sdImage: null,
  sdRequiresReset: false,
  cameraActive: false,
  gpuStatus: null,
  latestFrame: null,
  pressedKeys: new Set<string>(),
  statsText: '—',
  pingRttMs: null,
  keyLatencyMs: null,
  logs: [],
  crashDetail: null,
  lastError: null,
  loadError: null,
  runtimeInfo: null,
  firmwareProfiles: [],
  localDefaultFirmwareDir: null,

  setTransportMode: (transportMode) => set({ transportMode }),
  setPhase: (phase) => set({ phase }),
  setSidecarConnected: (sidecarConnected) => set({ sidecarConnected }),
  setSidecarBooted: (sidecarBooted) => set({ sidecarBooted }),
  pushMilestone: (name) => set((s) => (s.milestones.includes(name) ? s : { milestones: [...s.milestones, name] })),
  resetMilestones: () => set({ milestones: [] }),
  setSpeed: (speed) => set({ speed }),
  setDeviceState: (backlight, keypadLed, vibrator) => set({ backlight, keypadLed, vibrator }),
  setPowerEnvState: (patch) =>
    set((s) => ({
      batteryPct: patch.batteryPct ?? s.batteryPct,
      chargerConnected: patch.charger ?? s.chargerConnected,
      headsetConnected: patch.headset ?? s.headsetConnected,
    })),
  setStorageState: (sdMounted, sdImage, sdRequiresReset) => set({ sdMounted, sdImage, sdRequiresReset }),
  setCameraActive: (cameraActive) => set({ cameraActive }),
  setGpuStatus: (gpuStatus) => set({ gpuStatus }),
  setLatestFrame: (latestFrame) => set({ latestFrame }),
  setKeyPressed: (key, down) =>
    set((s) => {
      const next = new Set(s.pressedKeys);
      if (down) next.add(key);
      else next.delete(key);
      return { pressedKeys: next };
    }),
  clearPressedKeys: () => set({ pressedKeys: new Set<string>() }),
  setStatsText: (statsText) => set({ statsText }),
  setPingRttMs: (pingRttMs) => set({ pingRttMs }),
  setKeyLatencyMs: (keyLatencyMs) => set({ keyLatencyMs }),
  appendLog: (line) =>
    set((s) => {
      const stamp = new Date().toLocaleTimeString();
      return { logs: [`[${stamp}] ${line}`, ...s.logs].slice(0, 60) };
    }),
  setCrashDetail: (crashDetail) => set({ crashDetail }),
  setLastError: (lastError) => set({ lastError }),
  setLoadError: (loadError) => set({ loadError }),
  setRuntimeInfo: (runtimeInfo) => set({ runtimeInfo }),
  setFirmwareProfiles: (firmwareProfiles) => set({ firmwareProfiles }),
  setLocalDefaultFirmwareDir: (localDefaultFirmwareDir) => set({ localDefaultFirmwareDir }),
}));
