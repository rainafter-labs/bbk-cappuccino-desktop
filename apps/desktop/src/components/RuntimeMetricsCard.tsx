import { useSyncExternalStore } from 'react';
import { MESSAGES, type Locale } from '@/i18n';
import { getLatestSceneMetrics, subscribeSceneMetrics } from '@/stores/frameChannel';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { RuntimeInfo } from '@/types';

export interface RuntimeMetricsCardProps {
  t: (typeof MESSAGES)[Locale];
  runtimeInfo: RuntimeInfo | null;
  keyLatencyMs: number | null;
}

/** 展示宿主运行时、显卡状态、实时帧率与按键延迟（仅在面板可见时按需订阅指标） */
export function RuntimeMetricsCard({ t, runtimeInfo, keyLatencyMs }: RuntimeMetricsCardProps) {
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);
  const metrics = useSyncExternalStore(subscribeSceneMetrics, getLatestSceneMetrics, getLatestSceneMetrics);
  return (
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.runtimeInfo}</h3>
      </div>
      <div className="lg-group-list">
        <div className="kv-grid">
          <span className="kv-label">{t.metricRuntime}</span>
          <span className="kv-val">
            {runtimeInfo ? `${runtimeInfo.runtime} (${runtimeInfo.targetTriple})` : 'Browser'}
          </span>
          <span className="kv-label">WebGL</span>
          <span className="kv-val">{metrics?.webglVersion ?? '—'}</span>
          <span className="kv-label">GPU</span>
          <span className="kv-val">{metrics?.rendererName ?? '—'}</span>
          {gpuStatus && (
            <>
              <span className="kv-label">{t.metricGpuPolicy}</span>
              <span className="kv-val">
                {gpuStatus.appliedGpuId} ({gpuStatus.adapters.length})
              </span>
            </>
          )}
          <span className="kv-label">{t.fpsAvg}</span>
          <span className="kv-val">
            {metrics
              ? `${metrics.avgFps.toFixed(1)} / ${metrics.p05Fps.toFixed(1)} / ${metrics.minFps.toFixed(1)}`
              : '—'}
          </span>
          <span className="kv-label">
            {t.drawCalls} / {t.triangles}
          </span>
          <span className="kv-val">{metrics ? `${metrics.drawCalls} / ${metrics.triangles}` : '—'}</span>
          <span className="kv-label">{t.keyLatency}</span>
          <span className="kv-val">{keyLatencyMs !== null ? `${keyLatencyMs} ms` : '—'}</span>
        </div>
      </div>
    </section>
  );
}
