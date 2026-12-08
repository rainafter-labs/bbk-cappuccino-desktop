import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { type I518ManifestV1, validateI518Manifest } from '@bbk-cappuccino/device-i518';
import {
  type EmuEvent,
  type EmuFrameEvent,
  type EmuTransport,
  MockTransport,
  TauriTransport,
} from '@bbk-cappuccino/emu-client';
import type { RuntimeInfo, TransportMode } from '@/types';
import { roundNumber } from '@/utils/timing';

const MANIFEST_URL = '/assets/i518/manifest.json';

export interface UseEmuSessionOptions {
  isTauriEnv: boolean;
  transportMode: TransportMode;
}

/**
 * 管理模拟器资产清单、传输实例、帧/事件订阅以及 sidecar 控制命令。
 */
export function useEmuSession({ isTauriEnv, transportMode }: UseEmuSessionOptions) {
  const [manifest, setManifest] = useState<I518ManifestV1 | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo | null>(null);
  const [backlight, setBacklight] = useState<number>(1.0);
  const [latestFrame, setLatestFrame] = useState<EmuFrameEvent | null>(null);
  const [pressedKeys, setPressedKeys] = useState<Set<string>>(() => new Set());
  const [logs, setLogs] = useState<string[]>([]);
  const [pingRttMs, setPingRttMs] = useState<number | null>(null);
  const [keyLatencyMs, setKeyLatencyMs] = useState<number | null>(null);
  const [statsText, setStatsText] = useState<string>('—');
  const [sidecarConnected, setSidecarConnected] = useState(false);
  const [sidecarBooted, setSidecarBooted] = useState(false);

  const pendingKeyTsRef = useRef<number | null>(null);

  const appendLog = useCallback((line: string) => {
    const stamp = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${stamp}] ${line}`, ...prev].slice(0, 60));
  }, []);

  // 拉取并按契约校验 i518 资产清单
  useEffect(() => {
    let cancelled = false;
    fetch(MANIFEST_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${MANIFEST_URL}`);
        return res.json();
      })
      .then((raw) => {
        if (cancelled) return;
        setManifest(validateI518Manifest(raw));
      })
      .catch((err) => {
        if (!cancelled) setLoadError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Tauri 宿主环境下读取当前后端运行时与 sidecar 启动规格
  useEffect(() => {
    if (!isTauriEnv) return;
    invoke<RuntimeInfo>('get_runtime_info')
      .then((info) => {
        setRuntimeInfo(info);
        setSidecarConnected(info.sidecarRunning);
      })
      .catch((err) => appendLog(`get_runtime_info failed: ${String(err)}`));
  }, [isTauriEnv, appendLog]);

  // 根据模式实例化对应的传输通道
  const transport: EmuTransport = useMemo(() => {
    if (transportMode === 'tauri' && isTauriEnv) {
      return new TauriTransport();
    }
    return new MockTransport({ frameIntervalMs: 33 });
  }, [transportMode, isTauriEnv]);

  // 订阅帧输出与控制事件；Mock 模式在挂载后自动连接并引导
  useEffect(() => {
    const unsubFrame = transport.onFrame((frame) => {
      setLatestFrame(frame);
    });
    const unsubEvent = transport.onEvent((ev: EmuEvent) => {
      if (ev.type === 'hello_ack') {
        setSidecarConnected(true);
        appendLog(`hello_ack: protocol=${ev.data.protocol_version}, pkg=${ev.data.package_version}`);
      } else if (ev.type === 'ready') {
        setSidecarBooted(true);
        appendLog(`ready: ${ev.data.width}x${ev.data.height}, symbols=${ev.data.symbols_count}`);
      } else if (ev.type === 'device_state') {
        setBacklight(ev.data.backlight);
      } else if (ev.type === 'stats') {
        setStatsText(`speed=${ev.data.speed.toFixed(2)}x fps=${ev.data.fps.toFixed(1)} frames=${ev.data.frame_count}`);
      } else if (ev.type === 'milestone') {
        appendLog(`milestone: ${ev.data.name}`);
      } else if (ev.type === 'error' || ev.type === 'fatal') {
        appendLog(`${ev.type}(${ev.data.code}): ${ev.data.message}`);
      } else if (ev.type === 'shutdown_ack') {
        setSidecarBooted(false);
        setSidecarConnected(false);
        appendLog(`shutdown_ack: flushed=${String(ev.data.flushed)}`);
      }
    });

    if (transport.kind === 'mock') {
      void transport.connect().then(() => transport.boot({ audio_sink: 'protocol', camera_mode: 'external' }));
    }

    return () => {
      unsubFrame();
      unsubEvent();
      if (transport.kind === 'mock') {
        void transport.shutdown();
      }
    };
  }, [transport, appendLog]);

  const handleKeyInteraction = useCallback(
    (semanticKey: string, down: boolean) => {
      setPressedKeys((prev) => {
        const next = new Set(prev);
        if (down) next.add(semanticKey);
        else next.delete(semanticKey);
        return next;
      });
      if (down) {
        pendingKeyTsRef.current = performance.now();
      }
      void transport.sendKey(semanticKey, down).catch((err) => {
        appendLog(`sendKey(${semanticKey}) err: ${String(err)}`);
      });
    },
    [transport, appendLog],
  );

  const releaseAllPressedKeys = useCallback(() => {
    setPressedKeys(new Set());
    void transport.releaseAllKeys().catch(() => {});
  }, [transport]);

  const handleFrameRendered = useCallback((renderedAtMs: number) => {
    if (pendingKeyTsRef.current !== null) {
      const delta = renderedAtMs - pendingKeyTsRef.current;
      pendingKeyTsRef.current = null;
      setKeyLatencyMs(roundNumber(delta));
    }
  }, []);

  const handleConnectSidecar = useCallback(async () => {
    if (transport.kind !== 'tauri') return;
    try {
      const ack = await transport.connect();
      setSidecarConnected(true);
      appendLog(`Sidecar connected: v${ack.protocol_version} (${ack.package_version})`);
    } catch (err) {
      appendLog(`Sidecar connect failed: ${String(err)}`);
    }
  }, [transport, appendLog]);

  const handleBootDefault = useCallback(async () => {
    if (transport.kind !== 'tauri') return;
    try {
      await transport.boot({ audio_sink: 'protocol', camera_mode: 'external' });
    } catch (err) {
      appendLog(`Boot failed: ${String(err)}`);
    }
  }, [transport, appendLog]);

  const handlePickFirmwareAndBoot = useCallback(async () => {
    if (!isTauriEnv || transport.kind !== 'tauri') return;
    const selected = await openDialog({ directory: true, multiple: false });
    if (typeof selected === 'string' && selected.length > 0) {
      try {
        await transport.boot({
          firmware_dir: selected,
          audio_sink: 'protocol',
          camera_mode: 'external',
        });
      } catch (err) {
        appendLog(`Boot(${selected}) failed: ${String(err)}`);
      }
    }
  }, [isTauriEnv, transport, appendLog]);

  const handleRestartSidecar = useCallback(async () => {
    if (!isTauriEnv) return;
    try {
      const ack = await invoke<{ protocol_version: string; package_version: string }>('sidecar_restart');
      setSidecarConnected(true);
      setSidecarBooted(false);
      appendLog(`Restarted sidecar: v${ack.protocol_version}`);
    } catch (err) {
      appendLog(`Restart failed: ${String(err)}`);
    }
  }, [isTauriEnv, appendLog]);

  const handleStopSidecar = useCallback(async () => {
    try {
      await transport.shutdown();
    } catch (err) {
      appendLog(`Stop failed: ${String(err)}`);
    }
  }, [transport, appendLog]);

  const handlePing = useCallback(async () => {
    const start = performance.now();
    if (transport.kind === 'tauri') {
      try {
        const res = await invoke<{ rttMs: number }>('sidecar_ping', { ts: start });
        setPingRttMs(roundNumber(res.rttMs));
        appendLog(`pong rtt=${res.rttMs.toFixed(2)} ms`);
      } catch (err) {
        appendLog(`ping failed: ${String(err)}`);
      }
    } else {
      await transport.ping(start);
      setPingRttMs(roundNumber(performance.now() - start));
    }
  }, [transport, appendLog]);

  const handleRunControl = useCallback(
    (op: 'pause' | 'resume' | 'reset') => {
      void transport.runControl({ op }).catch((err) => {
        appendLog(`runControl(${op}) failed: ${String(err)}`);
      });
    },
    [transport, appendLog],
  );

  return {
    manifest,
    loadError,
    setLoadError,
    runtimeInfo,
    backlight,
    latestFrame,
    pressedKeys,
    logs,
    pingRttMs,
    keyLatencyMs,
    statsText,
    sidecarConnected,
    sidecarBooted,
    handleKeyInteraction,
    releaseAllPressedKeys,
    handleFrameRendered,
    handleConnectSidecar,
    handleBootDefault,
    handlePickFirmwareAndBoot,
    handleRestartSidecar,
    handleStopSidecar,
    handlePing,
    handleRunControl,
  };
}
