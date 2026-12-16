import { useSyncExternalStore } from 'react';
import { SettingsGroup, SettingsInfoRow } from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES, type Locale } from '@/i18n';
import { getLatestSceneMetrics, subscribeSceneMetrics } from '@/stores/frameChannel';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { RuntimeInfo } from '@/types';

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
          metrics ? `${metrics.avgFps.toFixed(1)} / ${metrics.p05Fps.toFixed(1)} / ${metrics.minFps.toFixed(1)}` : '—'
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
