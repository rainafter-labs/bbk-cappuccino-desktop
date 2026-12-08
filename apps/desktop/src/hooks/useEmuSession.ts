import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { WebAudioEngine } from '@bbk-cappuccino/audio';
import { type I518ManifestV1, validateI518Manifest } from '@bbk-cappuccino/device-i518';
import { type EmuTransport, MockTransport, TauriTransport } from '@bbk-cappuccino/emu-client';
import { commands } from '@/bindings';
import { useEmuTransportEvents } from '@/hooks/useEmuTransportEvents';
import { prefsToSettingsDto } from '@/stores/prefsCodec';
import { getAppStoreSnapshot, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState, RuntimeInfo } from '@/types';
import { roundNumber } from '@/utils/timing';

const MANIFEST_URL = '/assets/i518/manifest.json';

export interface UseEmuSessionOptions {
  isTauriEnv: boolean;
}

/**
 * 统一编排资产清单加载、Tauri 设置与多 GPU 初始化、WebAudio 空间音频、外设/SD 交互与 sidecar 会话生命周期。
 */
export function useEmuSession({ isTauriEnv }: UseEmuSessionOptions) {
  const [manifest, setManifest] = useState<I518ManifestV1 | null>(null);
  const transportMode = useEmulatorStore((s) => s.transportMode);
  const masterVolume = useAppStore((s) => s.masterVolume);
  const muted = useAppStore((s) => s.muted);

  const pendingKeyTsRef = useRef<number | null>(null);
  const bootStartedRef = useRef(false);
  const audioEngineRef = useRef<WebAudioEngine | null>(null);

  // Why: 将 WebAudioEngine 生命周期托管在 useRef + useEffect 中而非 useMemo，避免 React 19 StrictMode 双重挂载先 dispose 单例导致永久静音。
  const getAudioEngine = useCallback(() => {
    if (!audioEngineRef.current || audioEngineRef.current.isDisposed) {
      const initial = getAppStoreSnapshot();
      audioEngineRef.current = new WebAudioEngine({
        initialVolume: initial.masterVolume,
        initialMuted: initial.muted,
      });
    }
    return audioEngineRef.current;
  }, []);

  useEffect(() => {
    const engine = getAudioEngine();
    const snap = getAppStoreSnapshot();
    engine.setMasterVolume(snap.masterVolume);
    engine.setMuted(snap.muted);
    return () => {
      if (audioEngineRef.current === engine) {
        audioEngineRef.current = null;
      }
      void engine.dispose();
    };
  }, [getAudioEngine]);

  useEffect(() => {
    const engine = getAudioEngine();
    engine.setMasterVolume(masterVolume);
    engine.setMuted(muted);
  }, [getAudioEngine, masterVolume, muted]);

  const unlockAudio = useCallback(() => {
    void getAudioEngine()
      .unlock()
      .catch(() => {});
  }, [getAudioEngine]);

  useEffect(() => {
    let cancelled = false;
    fetch(MANIFEST_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${MANIFEST_URL}`);
        return res.json();
      })
      .then((raw) => {
        if (!cancelled) setManifest(validateI518Manifest(raw));
      })
      .catch((err) => {
        if (!cancelled) useEmulatorStore.getState().setLoadError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const tauriTransport = useMemo(() => (isTauriEnv ? new TauriTransport() : null), [isTauriEnv]);
  const mockTransport = useMemo(() => new MockTransport({ frameIntervalMs: 33 }), []);
  const transport: EmuTransport = transportMode === 'tauri' && tauriTransport ? tauriTransport : mockTransport;

  const bindTransportListeners = useEmuTransportEvents({
    isTauriEnv,
    getAudioEngine,
    audioEngineRef,
  });

  useEffect(() => {
    if (!tauriTransport) return;
    return bindTransportListeners(tauriTransport, 'tauri');
  }, [tauriTransport, bindTransportListeners]);

  useEffect(() => {
    if (transportMode !== 'mock' || !mockTransport) return;
    const unsub = bindTransportListeners(mockTransport, 'mock');
    const emu = useEmulatorStore.getState();
    emu.setPhase('booting');
    emu.resetMilestones();
    void mockTransport.connect().then(() => mockTransport.boot({ audio_sink: 'protocol', camera_mode: 'external' }));
    return () => {
      unsub();
      audioEngineRef.current?.stopAll();
      void mockTransport.shutdown();
    };
  }, [transportMode, mockTransport, bindTransportListeners]);

  const bootFirmwareDir = useCallback(
    async (firmwareDir: string | undefined, opts: BootPreferencesState) => {
      unlockAudio();
      const emu = useEmulatorStore.getState();
      emu.resetMilestones();
      emu.setCrashDetail(null);
      emu.setLastError(null);
      emu.setPhase('connecting');

      const useTauriTarget = Boolean(tauriTransport && (firmwareDir || emu.transportMode === 'tauri'));
      const targetTransport: EmuTransport = useTauriTarget && tauriTransport ? tauriTransport : mockTransport;

      try {
        if (useTauriTarget && emu.transportMode !== 'tauri') {
          emu.setTransportMode('tauri');
        }
        if (useTauriTarget) {
          if (emu.sidecarBooted) {
            audioEngineRef.current?.stopAll();
            await commands.sidecarRestart();
            emu.setSidecarConnected(true);
            emu.setSidecarBooted(false);
          } else if (!emu.sidecarConnected) {
            await targetTransport.connect();
            emu.setSidecarConnected(true);
          }
        }
        emu.setPhase('booting');
        await targetTransport.boot({
          ...(firmwareDir ? { firmware_dir: firmwareDir } : {}),
          ...(opts.sdImg ? { sd_img: opts.sdImg } : {}),
          skip_boot_anim: opts.skipBootAnim,
          virtual_sim: opts.virtualSim,
          enable_net: opts.enableNet,
          audio_sink: 'protocol',
          camera_mode: 'external',
        });
      } catch (err) {
        emu.setPhase('error');
        emu.setLastError(String(err));
        emu.appendLog(`Boot failed: ${String(err)}`);
      }
    },
    [tauriTransport, mockTransport, unlockAudio],
  );

  const refreshGpuStatus = useCallback(async () => {
    if (!isTauriEnv) return null;
    const status = await commands.gpuGetStatus();
    useEmulatorStore.getState().setGpuStatus(status);
    return status;
  }, [isTauriEnv]);

  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;

    const isUrlBench =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('p0bench') === '1';

    if (!isTauriEnv) {
      useAppStore.getState().hydrateFromBrowserStorage();
      const app = useAppStore.getState();
      if (!isUrlBench && !app.complianceAccepted) {
        app.setWizardOpen(true);
      }
      return;
    }

    void (async () => {
      try {
        const [info, settings, profiles, localDefault, gpuStatus] = await Promise.all([
          invoke<RuntimeInfo>('get_runtime_info'),
          commands.settingsGet(),
          commands.firmwareList(),
          commands.firmwareDetectLocalDefault(),
          commands.gpuGetStatus().catch(() => null),
        ]);

        const emu = useEmulatorStore.getState();
        emu.setRuntimeInfo(info);
        emu.setSidecarConnected(info.sidecarRunning);
        emu.setFirmwareProfiles(profiles);
        emu.setLocalDefaultFirmwareDir(localDefault);
        if (gpuStatus) emu.setGpuStatus(gpuStatus);

        const app = useAppStore.getState();
        app.hydrate(settings);

        if (info.autoBench || isUrlBench) {
          return;
        }

        const active = profiles.find((p) => p.id === settings.activeFirmwareId && p.validOnDisk);
        if (settings.complianceAccepted && active) {
          await bootFirmwareDir(active.firmwareDir, {
            skipBootAnim: settings.bootOptions.skipBootAnim,
            virtualSim: settings.bootOptions.virtualSim,
            enableNet: settings.bootOptions.enableNet,
            sdImg: settings.bootOptions.sdImg,
          });
        } else {
          app.setWizardOpen(true);
        }
      } catch (err) {
        useEmulatorStore.getState().appendLog(`Startup init failed: ${String(err)}`);
      }
    })();
  }, [isTauriEnv, bootFirmwareDir]);

  const refreshFirmwareProfiles = useCallback(async () => {
    if (!isTauriEnv) return [];
    const list = await commands.firmwareList();
    useEmulatorStore.getState().setFirmwareProfiles(list);
    return list;
  }, [isTauriEnv]);

  const handleKeyInteraction = useCallback(
    (semanticKey: string, down: boolean) => {
      if (down) {
        unlockAudio();
        pendingKeyTsRef.current = performance.now();
      }
      useEmulatorStore.getState().setKeyPressed(semanticKey, down);
      void transport.sendKey(semanticKey, down).catch((err) => {
        useEmulatorStore.getState().appendLog(`sendKey(${semanticKey}) err: ${String(err)}`);
      });
    },
    [transport, unlockAudio],
  );

  const releaseAllPressedKeys = useCallback(() => {
    useEmulatorStore.getState().clearPressedKeys();
    void transport.releaseAllKeys().catch(() => {});
  }, [transport]);

  const handleFrameRendered = useCallback((renderedAtMs: number) => {
    if (pendingKeyTsRef.current !== null) {
      const delta = renderedAtMs - pendingKeyTsRef.current;
      pendingKeyTsRef.current = null;
      useEmulatorStore.getState().setKeyLatencyMs(roundNumber(delta));
    }
  }, []);

  const handleConnectSidecar = useCallback(async () => {
    if (transport.kind !== 'tauri') return;
    try {
      const ack = await transport.connect();
      useEmulatorStore.getState().setSidecarConnected(true);
      useEmulatorStore.getState().appendLog(`Sidecar connected: v${ack.protocol_version} (${ack.package_version})`);
    } catch (err) {
      useEmulatorStore.getState().appendLog(`Sidecar connect failed: ${String(err)}`);
    }
  }, [transport]);

  const handleBootActiveFirmware = useCallback(async () => {
    const app = useAppStore.getState();
    const emu = useEmulatorStore.getState();
    if (emu.transportMode === 'mock') {
      await bootFirmwareDir(undefined, app.bootOptions);
      return;
    }
    const active = emu.firmwareProfiles.find((p) => p.id === app.activeFirmwareId && p.validOnDisk);
    if (!active) {
      app.setWizardOpen(true);
      return;
    }
    await bootFirmwareDir(active.firmwareDir, app.bootOptions);
  }, [bootFirmwareDir]);

  const handlePickFirmwareAndBoot = useCallback(async () => {
    if (!isTauriEnv || !tauriTransport) return;
    const selected = await openDialog({ directory: true, multiple: false });
    if (typeof selected === 'string' && selected.length > 0) {
      await bootFirmwareDir(selected, useAppStore.getState().bootOptions);
    }
  }, [isTauriEnv, tauriTransport, bootFirmwareDir]);

  const handleRestartSidecar = useCallback(async () => {
    const emu = useEmulatorStore.getState();
    const app = useAppStore.getState();
    if (emu.transportMode === 'mock') {
      await mockTransport.runControl({ op: 'reset' });
      return;
    }
    if (!isTauriEnv) return;
    try {
      audioEngineRef.current?.stopAll();
      const ack = await commands.sidecarRestart();
      emu.setSidecarConnected(true);
      emu.setSidecarBooted(false);
      emu.setPhase('idle');
      emu.resetMilestones();
      emu.setCrashDetail(null);
      emu.appendLog(`Restarted sidecar: v${ack.protocol_version}`);
      const active = emu.firmwareProfiles.find((p) => p.id === app.activeFirmwareId && p.validOnDisk);
      if (active) {
        await bootFirmwareDir(active.firmwareDir, app.bootOptions);
      }
    } catch (err) {
      emu.appendLog(`Restart failed: ${String(err)}`);
    }
  }, [isTauriEnv, mockTransport, bootFirmwareDir]);

  const handleStopSidecar = useCallback(async () => {
    try {
      audioEngineRef.current?.stopAll();
      await transport.shutdown();
    } catch (err) {
      useEmulatorStore.getState().appendLog(`Stop failed: ${String(err)}`);
    }
  }, [transport]);

  const handlePing = useCallback(async () => {
    const start = performance.now();
    const emu = useEmulatorStore.getState();
    if (transport.kind === 'tauri') {
      try {
        const res = await commands.sidecarPing(start);
        const rtt = res.rttMs ?? 0;
        emu.setPingRttMs(roundNumber(rtt));
        emu.appendLog(`pong rtt=${rtt.toFixed(2)} ms`);
      } catch (err) {
        emu.appendLog(`ping failed: ${String(err)}`);
      }
    } else {
      await transport.ping(start);
      emu.setPingRttMs(roundNumber(performance.now() - start));
    }
  }, [transport]);

  const handleRunControl = useCallback(
    (op: 'pause' | 'resume' | 'reset') => {
      unlockAudio();
      const emu = useEmulatorStore.getState();
      if (op === 'pause') emu.setPhase('paused');
      if (op === 'resume') emu.setPhase('running');
      if (op === 'reset') {
        emu.resetMilestones();
        emu.setPhase('booting');
      }
      void transport.runControl({ op }).catch((err) => {
        emu.appendLog(`runControl(${op}) failed: ${String(err)}`);
      });
    },
    [transport, unlockAudio],
  );

  const handleSetSpeed = useCallback(
    (speed: number) => {
      useEmulatorStore.getState().setSpeed(speed);
      void transport.runControl({ op: 'speed', speed }).catch((err) => {
        useEmulatorStore.getState().appendLog(`setSpeed(${speed}) failed: ${String(err)}`);
      });
    },
    [transport],
  );

  const handleSetPowerEnv = useCallback(
    (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => {
      const emu = useEmulatorStore.getState();
      emu.setPowerEnvState(patch);
      void transport
        .setPowerEnv({
          ...(patch.batteryPct !== undefined ? { battery_pct: patch.batteryPct } : {}),
          ...(patch.charger !== undefined ? { charger: patch.charger } : {}),
          ...(patch.headset !== undefined ? { headset: patch.headset } : {}),
        })
        .catch((err) => emu.appendLog(`setPowerEnv failed: ${String(err)}`));
    },
    [transport],
  );

  const handleToggleSd = useCallback(
    (slotIndex?: number) => {
      const emu = useEmulatorStore.getState();
      const app = useAppStore.getState();
      const shouldInsert = !emu.sdMounted || slotIndex !== undefined;
      const fallbackImg = app.bootOptions.sdImg ?? `sd-slot-${slotIndex ?? 1}.img`;
      void transport
        .setSd(shouldInsert ? { op: 'insert', image: fallbackImg } : { op: 'eject' })
        .catch((err) => emu.appendLog(`setSd failed: ${String(err)}`));
    },
    [transport],
  );

  const handlePickSdImage = useCallback(async () => {
    if (!isTauriEnv) {
      void transport.setSd({ op: 'insert', image: 'mock-sd-card.img' });
      return;
    }
    const selected = await openDialog({
      directory: false,
      multiple: false,
      filters: [{ name: 'SD Disk Image', extensions: ['img', 'bin'] }],
    });
    if (typeof selected === 'string' && selected) {
      const app = useAppStore.getState();
      app.updatePrefs({ bootOptions: { ...app.bootOptions, sdImg: selected } }, true);
      void transport.setSd({ op: 'insert', image: selected });
    }
  }, [isTauriEnv, transport]);

  const handleRequestScreenshot = useCallback(() => {
    const fmt = transport.kind === 'tauri' ? 'png' : 'rgb24';
    void transport.requestScreenshot(fmt).catch((err) => {
      useEmulatorStore.getState().appendLog(`screenshot failed: ${String(err)}`);
    });
  }, [transport]);

  const handleRestartApp = useCallback(async () => {
    if (!isTauriEnv) return;
    const snap = getAppStoreSnapshot();
    await commands.settingsUpdate(prefsToSettingsDto(snap)).catch(() => {});
    await commands.appRestart();
  }, [isTauriEnv]);

  return {
    manifest,
    unlockAudio,
    refreshFirmwareProfiles,
    refreshGpuStatus,
    bootFirmwareDir,
    handleBootActiveFirmware,
    handleKeyInteraction,
    releaseAllPressedKeys,
    handleFrameRendered,
    handleConnectSidecar,
    handlePickFirmwareAndBoot,
    handleRestartSidecar,
    handleStopSidecar,
    handlePing,
    handleRunControl,
    handleSetSpeed,
    handleSetPowerEnv,
    handleToggleSd,
    handlePickSdImage,
    handleRequestScreenshot,
    handleRestartApp,
  };
}
