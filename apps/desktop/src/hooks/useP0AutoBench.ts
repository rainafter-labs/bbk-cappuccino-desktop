import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { I518ManifestV1 } from '@bbk-cappuccino/device-i518';
import { MockTransport, TauriTransport } from '@bbk-cappuccino/emu-client';
import type { QualityTier, SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { runGetUserMediaSmoke, runWebAudioSpatialSmoke } from '@/diagnostics';
import { getLatestSceneMetrics, subscribeSceneMetrics } from '@/stores/frameChannel';
import { useAppStore } from '@/stores/useAppStore';
import type { RuntimeInfo } from '@/types';
import { roundNumber, sleep } from '@/utils/timing';

export interface UseP0AutoBenchOptions {
  isTauriEnv: boolean;
  runtimeInfo: RuntimeInfo | null;
  manifest: I518ManifestV1 | null;
  metricsRef: React.RefObject<SceneBenchmarkMetrics | null>;
  setBenchmarkSpin: (spinning: boolean) => void;
  setQuality: (tier: QualityTier) => void;
}

async function runSidecarSmokeSuite(runtimeInfo: RuntimeInfo | null): Promise<Record<string, unknown>> {
  try {
    const tauriTr = new TauriTransport();
    const ack = await tauriTr.connect();
    const pingRes = await invoke<{ rttMs: number }>('sidecar_ping', {
      ts: performance.now(),
    });
    let realFirmwareFrameMs: number | null = null;
    if (runtimeInfo?.launch.defaultFirmwareAvailable) {
      const bootStart = performance.now();
      await new Promise<void>((resolve) => {
        let done = false;
        const off = tauriTr.onFrame(() => {
          if (!done) {
            done = true;
            realFirmwareFrameMs = roundNumber(performance.now() - bootStart);
            off();
            resolve();
          }
        });
        void tauriTr.boot({ audio_sink: 'protocol', camera_mode: 'external' });
        setTimeout(() => {
          if (!done) {
            done = true;
            off();
            resolve();
          }
        }, 8000);
      });
    }
    const flushed = await invoke<boolean>('sidecar_stop');
    return {
      ok: true,
      protocolVersion: ack.protocol_version,
      packageVersion: ack.package_version,
      pingRttMs: roundNumber(pingRes.rttMs),
      defaultFirmwareAvailable: runtimeInfo?.launch.defaultFirmwareAvailable ?? false,
      realFirmwareFirstFrameMs: realFirmwareFrameMs,
      shutdownFlushed: flushed,
    };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

/**
 * 响应 `?p0bench=1` 或环境变量 `BBK_P0_BENCH=1`，自动执行三档画质基准、按键延迟、音视频冒烟及 Sidecar 联调报告。
 */
export function useP0AutoBench({
  isTauriEnv,
  runtimeInfo,
  manifest,
  metricsRef,
  setBenchmarkSpin,
  setQuality,
}: UseP0AutoBenchOptions): void {
  const benchRanRef = useRef(false);
  const [hasMetrics, setHasMetrics] = useState(() => getLatestSceneMetrics() !== null);

  useEffect(() => {
    if (hasMetrics) return;
    return subscribeSceneMetrics(() => {
      if (getLatestSceneMetrics() !== null) {
        setHasMetrics(true);
      }
    });
  }, [hasMetrics]);

  useEffect(() => {
    const isAutoBench =
      Boolean(runtimeInfo?.autoBench) ||
      (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('p0bench') === '1');
    if (!isAutoBench || !manifest || !hasMetrics || (isTauriEnv && !runtimeInfo) || benchRanRef.current) {
      return;
    }
    benchRanRef.current = true;

    void (async () => {
      // Why: 先收起所有弹窗与诊断抽屉并切到 Inspect 视角，保证 3D 视口全窗口满载采样与过往基准可比性。
      const app = useAppStore.getState();
      app.setWizardOpen(false);
      app.setSettingsOpen(false);
      app.setDiagnosticsOpen(false);
      app.jumpCameraPreset('inspect');
      await sleep(250);

      const tierResults: Record<string, unknown> = {};
      setBenchmarkSpin(true);
      for (const tier of ['low', 'high', 'ultra'] as const) {
        setQuality(tier);
        await sleep(2400);
        const m = metricsRef.current;
        tierResults[tier] = m
          ? {
              avgFps: roundNumber(m.avgFps),
              p05Fps: roundNumber(m.p05Fps),
              minFps: roundNumber(m.minFps),
              drawCalls: m.drawCalls,
              triangles: m.triangles,
            }
          : null;
      }
      setBenchmarkSpin(false);

      const mock = new MockTransport({ frameIntervalMs: 100 });
      const unsub = mock.onFrame(() => {});
      await mock.connect();
      await mock.boot({});
      const kStart = performance.now();
      await mock.sendKey('5', true);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const measuredKeyLatency = roundNumber(performance.now() - kStart);
      await mock.shutdown();
      unsub();

      const webAudioRes = await runWebAudioSpatialSmoke();
      const camRes = await runGetUserMediaSmoke();
      const sidecarSmoke = isTauriEnv ? await runSidecarSmokeSuite(runtimeInfo) : { skipped: true };

      const finalMetrics = metricsRef.current ?? getLatestSceneMetrics();
      if (!finalMetrics) return;
      const report = {
        runtime: runtimeInfo?.runtime ?? 'browser',
        viewport: {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          devicePixelRatio: window.devicePixelRatio,
        },
        webglVersion: finalMetrics.webglVersion,
        rendererName: finalMetrics.rendererName,
        vendorName: finalMetrics.vendorName,
        tiers: tierResults,
        keyLatencyMs: measuredKeyLatency,
        webaudioSmoke: webAudioRes,
        cameraSmoke: camRes,
        sidecarSmoke,
      };
      console.log('P0_BENCH_REPORT', JSON.stringify(report));
      if (isTauriEnv) {
        await invoke('report_p0_benchmark', { report });
      }
    })();
  }, [manifest, hasMetrics, isTauriEnv, runtimeInfo, metricsRef, setBenchmarkSpin, setQuality]);
}
