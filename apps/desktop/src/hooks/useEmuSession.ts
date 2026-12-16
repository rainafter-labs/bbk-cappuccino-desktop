import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { attachLogger, LogLevel } from '@tauri-apps/plugin-log';
import { type I518ManifestV1, validateI518Manifest } from '@bbk-cappuccino/device-i518';
import { type EmuTransport, MockTransport, TauriTransport } from '@bbk-cappuccino/emu-client';
import { commands } from '@/bindings';
import { useAudioEngineLifecycle } from '@/hooks/useAudioEngineLifecycle';
import { useCameraBridge } from '@/hooks/useCameraBridge';
import { useEmuTransportEvents } from '@/hooks/useEmuTransportEvents';
import { useSdCardActions } from '@/hooks/useSdCardActions';
import { MESSAGES } from '@/i18n';
import { appendAppLog } from '@/stores/logChannel';
import { prefsToSettingsDto } from '@/stores/prefsCodec';
import { getAppStoreSnapshot, getResolvedLocaleSnapshot, useAppStore } from '@/stores/useAppStore';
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
    (a.sdDir ?? null) === (b.sdDir ?? null)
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
  const hydrated = useAppStore((s) => s.hydrated);
  const hydrateError = useAppStore((s) => s.hydrateError);

  const pendingKeyTsRef = useRef<number | null>(null);
  const bootStartedRef = useRef(false);
  const lastBootedOptsRef = useRef<BootPreferencesState | null>(null);
  const lastBootedFirmwareRef = useRef<string | undefined>(undefined);
  const { audioEngineRef, getAudioEngine, unlockAudio, stopAllAudio } = useAudioEngineLifecycle();
  const cameraBridge = useCameraBridge({
    onLog: (msg) => useEmulatorStore.getState().appendLog(msg),
    onError: (kind) => {
      const app = useAppStore.getState();
      const t = MESSAGES[getResolvedLocaleSnapshot()];
      if (kind === 'api_missing') {
        app.showToast(t.cameraApiMissing, 'warn');
      } else if (kind === 'denied') {
        app.showToast(t.cameraPermissionDenied, 'warn');
      } else if (kind === 'no_device') {
        app.showToast(t.cameraNoDevice, 'info');
      } else {
        app.showToast(t.cameraCaptureFailed, 'warn');
      }
    },
  });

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
    cameraBridge,
  });

  useEffect(() => {
    if (!isTauriEnv) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const levelTag = (level: LogLevel): string => {
      switch (level) {
        case LogLevel.Error:
          return 'ERROR';
        case LogLevel.Warn:
          return 'WARN';
        case LogLevel.Info:
          return 'INFO';
        case LogLevel.Debug:
          return 'DEBUG';
        default:
          return 'TRACE';
      }
    };
    // Why: 将 Rust 侧 tauri-plugin-log 实时汇聚到批处理环形日志通道，确保设置日志页零轮询实时刷新。
    void attachLogger(({ level, message }) => {
      if (disposed || level < LogLevel.Info) return;
      const cleaned = message.trim();
      if (!cleaned) return;
      appendAppLog(`[${levelTag(level)}] ${cleaned}`);
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isTauriEnv]);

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
            cameraBridge.stop();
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
          sdDir: opts.sdDir,
        };
        lastBootedOptsRef.current = normalizedOpts;
        lastBootedFirmwareRef.current = firmwareDir;
        await targetTransport.boot({
          ...(firmwareDir ? { firmware_dir: firmwareDir } : {}),
          ...(normalizedOpts.sdDir ? { sd_dir: normalizedOpts.sdDir, no_sd: false } : { no_sd: true }),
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
    [tauriTransport, mockTransport, unlockAudio, stopAllAudio, cameraBridge],
  );

  const refreshGpuStatus = useCallback(async () => {
    if (!isTauriEnv) return null;
    const status = await commands.gpuGetStatus();
    useEmulatorStore.getState().setGpuStatus(status);
    return status;
  }, [isTauriEnv]);

  // Why: `useAppStore` 为模块级单例，开发态热更新或 store 重建会使 `hydrated` 回到 false，而组件级 `bootStartedRef` 仍为 true；
  // 独立监听未水合态自动补拉，确保无需重启即可恢复设置读写与固件确认交互。
  useEffect(() => {
    if (hydrated || hydrateError) return;
    let cancelled = false;
    void useAppStore
      .getState()
      .ensureHydrated(isTauriEnv)
      .then((ok) => {
        if (!cancelled && ok) {
          useEmulatorStore.getState().setPowerEnvState(useAppStore.getState().powerEnv);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated, hydrateError, isTauriEnv]);

  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;

    const isUrlBench =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('p0bench') === '1';

    if (!isTauriEnv) {
      void useAppStore.getState().ensureHydrated(false);
      const app = useAppStore.getState();
      useEmulatorStore.getState().setPowerEnvState(app.powerEnv);
      if (!isUrlBench && !app.complianceAccepted) {
        app.openSettings('firmware');
      }
      return;
    }

    void (async () => {
      // Why: 设置水合与 `get_runtime_info` 解耦并行，避免运行时探测异常或握手锁阻塞连带锁死固件确认界面。
      const [hydrateOk, info, gpuStatus] = await Promise.all([
        useAppStore.getState().ensureHydrated(true),
        invoke<RuntimeInfo>('get_runtime_info').catch((err) => {
          useEmulatorStore.getState().appendLog(`get_runtime_info failed: ${String(err)}`);
          return null;
        }),
        commands.gpuGetStatus().catch(() => null),
      ]);

      const emu = useEmulatorStore.getState();
      if (info) {
        emu.setRuntimeInfo(info);
        emu.setSidecarConnected(info.sidecarRunning);
        useAppStore.getState().setSystemLocale(info.systemLocale || null);
      }
      if (gpuStatus) emu.setGpuStatus(gpuStatus);

      const app = useAppStore.getState();
      if (!hydrateOk) {
        emu.appendLog(`Startup settings hydration failed: ${app.hydrateError ?? 'unknown'}`);
        if (!info?.autoBench && !isUrlBench) {
          app.openSettings('firmware');
        }
        return;
      }

      emu.setPowerEnvState(app.powerEnv);

      if (info?.autoBench || isUrlBench) {
        return;
      }

      if (info?.launch && app.complianceAccepted && app.firmwareDir) {
        await bootFirmwareDir(app.firmwareDir, {
          skipBootAnim: app.bootOptions.skipBootAnim,
          virtualSim: app.bootOptions.virtualSim,
          enableNet: app.bootOptions.enableNet,
          sdDir: app.bootOptions.sdDir,
        });
      } else {
        app.openSettings('firmware');
      }
    })();
  }, [isTauriEnv, bootFirmwareDir]);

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
    if (!app.complianceAccepted || !app.firmwareDir) {
      app.openSettings('firmware');
      return;
    }
    await bootFirmwareDir(app.firmwareDir, app.bootOptions);
  }, [bootFirmwareDir]);

  const handlePickFirmwareAndBoot = useCallback(async () => {
    if (!isTauriEnv || !tauriTransport) return;
    const selected = await openDialog({ directory: true, multiple: false });
    if (typeof selected === 'string' && selected.length > 0) {
      const app = useAppStore.getState();
      app.updatePrefs({ firmwareDir: selected }, true);
      await bootFirmwareDir(selected, app.bootOptions);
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
      cameraBridge.stop();
      const ack = await commands.sidecarRestart();
      emu.setSidecarConnected(true);
      emu.setSidecarBooted(false);
      emu.setPhase('idle');
      emu.resetMilestones();
      emu.setCrashDetail(null);
      emu.appendLog(`Restarted sidecar: v${ack.protocol_version}`);
      if (app.firmwareDir) {
        await bootFirmwareDir(app.firmwareDir, app.bootOptions);
      }
    } catch (err) {
      emu.appendLog(`Restart failed: ${String(err)}`);
    }
  }, [isTauriEnv, mockTransport, bootFirmwareDir, stopAllAudio, cameraBridge]);

  const handleStopSidecar = useCallback(async () => {
    try {
      stopAllAudio();
      cameraBridge.stop();
      await transport.shutdown();
      const emu = useEmulatorStore.getState();
      emu.setSidecarConnected(false);
      emu.setSidecarBooted(false);
      emu.setCameraActive(false);
      emu.setPhase('idle');
    } catch (err) {
      useEmulatorStore.getState().appendLog(`Stop failed: ${String(err)}`);
    }
  }, [transport, stopAllAudio, cameraBridge]);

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
          const targetDir = app.firmwareDir ?? lastBootedFirmwareRef.current;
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

  const { handlePickSdDir, handleToggleSd, handleClearSdDir } = useSdCardActions({
    isTauriEnv,
    transport,
  });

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
    handlePickSdDir,
    handleClearSdDir,
    handleRequestScreenshot,
    handleRestartApp,
  };
}
