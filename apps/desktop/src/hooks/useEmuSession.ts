import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { type I518ManifestV1, validateI518Manifest } from '@bbk-cappuccino/device-i518';
import { type EmuTransport, MockTransport, TauriTransport } from '@bbk-cappuccino/emu-client';
import { commands } from '@/bindings';
import { useAudioEngineLifecycle } from '@/hooks/useAudioEngineLifecycle';
import { useEmuTransportEvents } from '@/hooks/useEmuTransportEvents';
import { prefsToSettingsDto } from '@/stores/prefsCodec';
import { getAppStoreSnapshot, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState, RuntimeInfo } from '@/types';
import { roundNumber } from '@/utils/timing';

const MANIFEST_URL = '/assets/i518/manifest.json';

function areBootOptionsEqual(a: BootPreferencesState | null, b: BootPreferencesState): boolean {
  if (!a) return false;
  return (
    a.skipBootAnim === b.skipBootAnim &&
    a.virtualSim === b.virtualSim &&
    a.enableNet === b.enableNet &&
    (a.sdImg ?? null) === (b.sdImg ?? null)
  );
}

export interface UseEmuSessionOptions {
  isTauriEnv: boolean;
}

/**
 * 统一编排资产清单加载、Tauri 设置与多 GPU 初始化、WebAudio 空间音频、外设/SD 交互与 sidecar 会话生命周期。
 */
export function useEmuSession({ isTauriEnv }: UseEmuSessionOptions) {
  const [manifest, setManifest] = useState<I518ManifestV1 | null>(null);
  const transportMode = useEmulatorStore((s) => s.transportMode);

  const pendingKeyTsRef = useRef<number | null>(null);
  const bootStartedRef = useRef(false);
  const lastBootedOptsRef = useRef<BootPreferencesState | null>(null);
  const lastBootedFirmwareRef = useRef<string | undefined>(undefined);
  const { audioEngineRef, getAudioEngine, unlockAudio, stopAllAudio } = useAudioEngineLifecycle();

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
      stopAllAudio();
      void mockTransport.shutdown();
    };
  }, [transportMode, mockTransport, bindTransportListeners, stopAllAudio]);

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
            stopAllAudio();
            await commands.sidecarRestart();
            emu.setSidecarConnected(true);
            emu.setSidecarBooted(false);
          } else if (!emu.sidecarConnected) {
            await targetTransport.connect();
            emu.setSidecarConnected(true);
          }
        }
        emu.setPhase('booting');
        // Why: MT6235B 联网依赖虚拟 SIM 卡；同时显式传 no_config: true 防止本地联调目录的 emulator.toml 静默覆写桌面端开关。
        const effectiveVirtualSim = opts.virtualSim || opts.enableNet;
        const normalizedOpts: BootPreferencesState = {
          skipBootAnim: opts.skipBootAnim,
          virtualSim: effectiveVirtualSim,
          enableNet: opts.enableNet,
          sdImg: opts.sdImg,
          factoryConfigDir: opts.factoryConfigDir,
        };
        lastBootedOptsRef.current = normalizedOpts;
        lastBootedFirmwareRef.current = firmwareDir;
        await targetTransport.boot({
          ...(firmwareDir ? { firmware_dir: firmwareDir } : {}),
          ...(normalizedOpts.sdImg ? { sd_img: normalizedOpts.sdImg } : {}),
          ...(normalizedOpts.factoryConfigDir ? { factory_config_dir: normalizedOpts.factoryConfigDir } : {}),
          no_config: true,
          skip_boot_anim: normalizedOpts.skipBootAnim,
          virtual_sim: normalizedOpts.virtualSim,
          enable_net: normalizedOpts.enableNet,
          audio_sink: 'protocol',
          camera_mode: 'external',
        });
      } catch (err) {
        emu.setPhase('error');
        emu.setLastError(String(err));
        emu.appendLog(`Boot failed: ${String(err)}`);
      }
    },
    [tauriTransport, mockTransport, unlockAudio, stopAllAudio],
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
      useEmulatorStore.getState().setPowerEnvState(app.powerEnv);
      if (!isUrlBench && !app.complianceAccepted) {
        app.openSettings('firmware');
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
        emu.setPowerEnvState(useAppStore.getState().powerEnv);

        if (info.autoBench || isUrlBench) {
          return;
        }

        const active = profiles.find((p) => p.id === settings.activeFirmwareId && p.validOnDisk);
        if (info.launch && settings.complianceAccepted && active) {
          await bootFirmwareDir(active.firmwareDir, {
            skipBootAnim: settings.bootOptions.skipBootAnim,
            virtualSim: settings.bootOptions.virtualSim,
            enableNet: settings.bootOptions.enableNet,
            sdImg: settings.bootOptions.sdImg,
            factoryConfigDir: settings.bootOptions.factoryConfigDir,
          });
        } else {
          app.openSettings('firmware');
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
    } finally {
      const info = await invoke<RuntimeInfo>('get_runtime_info').catch(() => null);
      if (info) useEmulatorStore.getState().setRuntimeInfo(info);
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
      app.openSettings('firmware');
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
      stopAllAudio();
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
  }, [isTauriEnv, mockTransport, bootFirmwareDir, stopAllAudio]);

  const handleStopSidecar = useCallback(async () => {
    try {
      stopAllAudio();
      await transport.shutdown();
      const emu = useEmulatorStore.getState();
      emu.setSidecarConnected(false);
      emu.setSidecarBooted(false);
      emu.setCameraActive(false);
      emu.setPhase('idle');
    } catch (err) {
      useEmulatorStore.getState().appendLog(`Stop failed: ${String(err)}`);
    }
  }, [transport, stopAllAudio]);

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
        const app = useAppStore.getState();
        const curBootOpts = app.bootOptions;
        // Why: sidecar 的 run_control(reset) 会复用首次开机缓存的旧 _boot_params；
        // 若用户修改过虚拟 SIM 卡、允许联网、跳过开机动画或 SD 镜像，必须走冷重启重新下发最新 boot 参数才能生效。
        if (transport.kind === 'tauri' && !areBootOptionsEqual(lastBootedOptsRef.current, curBootOpts)) {
          const active = emu.firmwareProfiles.find((p) => p.id === app.activeFirmwareId && p.validOnDisk);
          const targetDir = active?.firmwareDir ?? lastBootedFirmwareRef.current;
          void bootFirmwareDir(targetDir, curBootOpts);
          return;
        }
        emu.resetMilestones();
        emu.setPhase('booting');
      }
      void transport.runControl({ op }).catch((err) => {
        emu.appendLog(`runControl(${op}) failed: ${String(err)}`);
      });
    },
    [transport, unlockAudio, bootFirmwareDir],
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
      const app = useAppStore.getState();
      const emu = useEmulatorStore.getState();
      const nextPowerEnv = {
        batteryPct: patch.batteryPct ?? app.powerEnv.batteryPct,
        charger: patch.charger ?? app.powerEnv.charger,
        headset: patch.headset ?? app.powerEnv.headset,
      };
      app.updatePrefs({ powerEnv: nextPowerEnv });
      emu.setPowerEnvState(patch);
      if (transport.kind === 'tauri' && !emu.sidecarBooted) {
        return;
      }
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
