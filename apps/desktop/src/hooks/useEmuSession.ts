import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { WebAudioEngine } from '@bbk-cappuccino/audio';
import { type I518ManifestV1, validateI518Manifest } from '@bbk-cappuccino/device-i518';
import {
  type EmuEvent,
  type EmuFrameEvent,
  type EmuTransport,
  MockTransport,
  TauriTransport,
} from '@bbk-cappuccino/emu-client';
import { commands } from '@/bindings';
import { MESSAGES } from '@/i18n';
import { getAppStoreSnapshot, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState, RuntimeInfo } from '@/types';
import { saveScreenshotPayload } from '@/utils/screenshot';
import { roundNumber } from '@/utils/timing';

const MANIFEST_URL = '/assets/i518/manifest.json';

export interface UseEmuSessionOptions {
  isTauriEnv: boolean;
}

/**
 * 统一编排资产清单加载、Tauri 设置与固件保险库初始化、8 通道 WebAudio 音频引擎、sidecar 会话与运行控制。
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

  // 加载并严格校验 i518 GLB 清单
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

  // Why: 将 TauriTransport 与 MockTransport 实例化及监听器分离绑定，避免从 Mock 切换回 Tauri 真机启动时因闭包未刷新而漏收 hello_ack/ready 事件。
  const tauriTransport = useMemo(() => (isTauriEnv ? new TauriTransport() : null), [isTauriEnv]);
  const mockTransport = useMemo(() => new MockTransport({ frameIntervalMs: 33 }), []);
  const transport: EmuTransport = transportMode === 'tauri' && tauriTransport ? tauriTransport : mockTransport;

  const bindTransportListeners = useCallback(
    (target: EmuTransport, expectedKind: 'tauri' | 'mock') => {
      const isCurrentKind = () => useEmulatorStore.getState().transportMode === expectedKind;

      const unsubFrame = target.onFrame((frame: EmuFrameEvent) => {
        if (!isCurrentKind()) return;
        const cur = useEmulatorStore.getState();
        cur.setLatestFrame(frame);
        if (cur.phase === 'booting' || cur.phase === 'connecting') {
          cur.setPhase('running');
        }
      });

      const unsubAudio = target.onAudio((cmd) => {
        if (!isCurrentKind()) return;
        void getAudioEngine().handleCommand(cmd, (id, has) => target.replyAudioHas(id, has));
      });

      const unsubEvent = target.onEvent((ev: EmuEvent) => {
        if (!isCurrentKind()) return;
        const cur = useEmulatorStore.getState();
        const app = useAppStore.getState();
        const t = MESSAGES[app.locale];

        if (ev.type === 'hello_ack') {
          cur.setSidecarConnected(true);
          cur.setCrashDetail(null);
          cur.setLastError(null);
          cur.appendLog(`hello_ack: protocol=${ev.data.protocol_version}, pkg=${ev.data.package_version}`);
        } else if (ev.type === 'ready') {
          cur.setSidecarBooted(true);
          cur.setPhase('running');
          cur.appendLog(`ready: ${ev.data.width}x${ev.data.height}, symbols=${ev.data.symbols_count}`);
        } else if (ev.type === 'milestone') {
          cur.pushMilestone(ev.data.name);
          cur.appendLog(`milestone: ${ev.data.name}`);
        } else if (ev.type === 'device_state') {
          cur.setDeviceState(ev.data.backlight, ev.data.keypad_led, ev.data.vibrator);
        } else if (ev.type === 'stats') {
          cur.setStatsText(
            `speed=${ev.data.speed.toFixed(2)}x fps=${ev.data.fps.toFixed(1)} frames=${ev.data.frame_count}`,
          );
          if (ev.data.paused && cur.phase === 'running') {
            cur.setPhase('paused');
          } else if (!ev.data.paused && cur.phase === 'paused') {
            cur.setPhase('running');
          }
        } else if (ev.type === 'error') {
          cur.appendLog(`error(${ev.data.code}): ${ev.data.message}`);
          if (ev.data.code === 'boot_failed') {
            cur.setPhase('error');
            cur.setLastError(ev.data.message);
          }
        } else if (ev.type === 'fatal') {
          cur.setSidecarBooted(false);
          cur.setSidecarConnected(false);
          cur.setPhase('crashed');
          cur.setCrashDetail(ev.data.detail ?? ev.data.message);
          cur.setLastError(ev.data.message);
          cur.appendLog(`fatal(${ev.data.code}): ${ev.data.message}`);
          audioEngineRef.current?.stopAll();
        } else if (ev.type === 'shutdown_ack') {
          cur.setSidecarBooted(false);
          cur.setSidecarConnected(false);
          cur.setPhase('idle');
          cur.resetMilestones();
          cur.setDeviceState(1, 0, false);
          audioEngineRef.current?.stopAll();
          cur.appendLog(`shutdown_ack: flushed=${String(ev.data.flushed)}`);
        } else if (ev.type === 'screenshot_data') {
          void saveScreenshotPayload(
            isTauriEnv,
            ev.data,
            () => app.showToast(t.screenshotSaved, 'ok'),
            (errMsg) => app.showToast(`${t.screenshotFailed}: ${errMsg}`, 'danger'),
          );
        }
      });

      return () => {
        unsubFrame();
        unsubAudio();
        unsubEvent();
      };
    },
    [getAudioEngine, isTauriEnv],
  );

  // Tauri 通道在宿主生命周期内保持持久订阅
  useEffect(() => {
    if (!tauriTransport) return;
    return bindTransportListeners(tauriTransport, 'tauri');
  }, [tauriTransport, bindTransportListeners]);

  // 仅当处于 Mock 模式时启动并订阅 MockTransport，切出时优雅关闭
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
          // Why: 若此前已经引导过旧固件，直接发送 boot 会触发 sidecar `already_booted`；须先重启 sidecar 再以新参数引导。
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

  // 应用启动时读取设置与固件档案，非 P0 基准模式下自动开机或弹出首次导入向导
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
        const [info, settings, profiles, localDefault] = await Promise.all([
          invoke<RuntimeInfo>('get_runtime_info'),
          commands.settingsGet(),
          commands.firmwareList(),
          commands.firmwareDetectLocalDefault(),
        ]);

        const emu = useEmulatorStore.getState();
        emu.setRuntimeInfo(info);
        emu.setSidecarConnected(info.sidecarRunning);
        emu.setFirmwareProfiles(profiles);
        emu.setLocalDefaultFirmwareDir(localDefault);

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

  const handleRequestScreenshot = useCallback(() => {
    const fmt = transport.kind === 'tauri' ? 'png' : 'rgb24';
    void transport.requestScreenshot(fmt).catch((err) => {
      useEmulatorStore.getState().appendLog(`screenshot failed: ${String(err)}`);
    });
  }, [transport]);

  return {
    manifest,
    unlockAudio,
    refreshFirmwareProfiles,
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
    handleRequestScreenshot,
  };
}
