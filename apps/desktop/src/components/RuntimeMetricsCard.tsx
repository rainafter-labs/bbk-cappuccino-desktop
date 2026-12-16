import { useEffect, useState, useSyncExternalStore } from 'react';
import { SettingsGroup, SettingsInfoRow } from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES, type Locale } from '@/i18n';
import { getLatestMetricsUpdatedAt, getLatestSceneMetrics, subscribeSceneMetrics } from '@/stores/frameChannel';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { RuntimeInfo } from '@/types';

const METRICS_IDLE_DECAY_MS = 2600;

export interface RuntimeMetricsCardProps {
  t: (typeof MESSAGES)[Locale];
  runtimeInfo: RuntimeInfo | null;
  keyLatencyMs: number | null;
  highlightAnchor?: string | null;
}

/** 展示宿主运行时、显卡状态、实时帧率与按键延迟（仅在面板可见时按需订阅指标） */
export function RuntimeMetricsCard({ t, runtimeInfo, keyLatencyMs, highlightAnchor }: RuntimeMetricsCardProps) {
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);
  const metrics = useSyncExternalStore(subscribeSceneMetrics, getLatestSceneMetrics, getLatestSceneMetrics);
  const [nowTs, setNowTs] = useState(() => (typeof performance !== 'undefined' ? performance.now() : 0));

  // Why: 主场景在 frameloop="demand" 下静止时不产生新帧；仅在诊断面板挂载期间挂 1s 轻量计时器，
  // 超过 2.6s 无新帧时实时归零帧率显示而非卡在陈旧历史数值，关闭面板立即销毁无常驻开销。
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTs(performance.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const updatedAt = getLatestMetricsUpdatedAt();
  const isIdleDecay = metrics !== null && updatedAt > 0 && nowTs - updatedAt > METRICS_IDLE_DECAY_MS;
  const displayAvgFps = isIdleDecay ? 0 : (metrics?.avgFps ?? 0);
  const displayP05Fps = isIdleDecay ? 0 : (metrics?.p05Fps ?? 0);
  const displayMinFps = isIdleDecay ? 0 : (metrics?.minFps ?? 0);

  return (
    <SettingsGroup
      title={t.runtimeInfo}
      anchor="diagnostics-metrics"
      highlighted={highlightAnchor === 'diagnostics-metrics'}
    >
      <SettingsInfoRow
        label={t.metricRuntime}
        mono
        value={runtimeInfo ? `${runtimeInfo.runtime} (${runtimeInfo.targetTriple})` : 'Browser'}
      />
      <SettingsInfoRow label="WebGL" mono value={metrics?.webglVersion ?? '—'} />
      <SettingsInfoRow label="GPU" mono value={metrics?.rendererName ?? '—'} />
      {gpuStatus && (
        <SettingsInfoRow
          label={t.metricGpuPolicy}
          mono
          value={`${gpuStatus.appliedGpuId} (${gpuStatus.adapters.length})`}
        />
      )}
      <SettingsInfoRow
        label={t.fpsAvg}
        mono
        value={
          metrics ? `${displayAvgFps.toFixed(1)} / ${displayP05Fps.toFixed(1)} / ${displayMinFps.toFixed(1)}` : '—'
        }
      />
      <SettingsInfoRow
        label={`${t.drawCalls} / ${t.triangles}`}
        mono
        value={metrics ? `${metrics.drawCalls} / ${metrics.triangles}` : '—'}
      />
      <SettingsInfoRow label={t.keyLatency} mono value={keyLatencyMs !== null ? `${keyLatencyMs} ms` : '—'} />
    </SettingsGroup>
  );
}
