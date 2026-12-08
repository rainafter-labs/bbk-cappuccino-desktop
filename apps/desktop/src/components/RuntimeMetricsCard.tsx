import type { SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { MESSAGES, type Locale } from '@/i18n';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { RuntimeInfo } from '@/types';

export interface RuntimeMetricsCardProps {
  t: (typeof MESSAGES)[Locale];
  runtimeInfo: RuntimeInfo | null;
  metrics: SceneBenchmarkMetrics | null;
  keyLatencyMs: number | null;
}

/** 展示宿主运行时、WebGL/多 GPU 状态、实时 FPS 分位数、Draw Calls 与按键延迟卡片 */
export function RuntimeMetricsCard({ t, runtimeInfo, metrics, keyLatencyMs }: RuntimeMetricsCardProps) {
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);
  return (
    <div className="card">
      <div className="card-title">{t.runtimeInfo}</div>
      <div className="kv-grid">
        <span className="kv-label">Runtime</span>
        <span className="kv-val">
          {runtimeInfo ? `${runtimeInfo.runtime} (${runtimeInfo.targetTriple})` : 'Browser'}
        </span>
        <span className="kv-label">WebGL</span>
        <span className="kv-val">{metrics?.webglVersion ?? '—'}</span>
        <span className="kv-label">GPU</span>
        <span className="kv-val">{metrics?.rendererName ?? '—'}</span>
        {gpuStatus && (
          <>
            <span className="kv-label">GPU Policy</span>
            <span className="kv-val">
              {gpuStatus.appliedGpuId} ({gpuStatus.adapters.length} adapters
              {gpuStatus.needsRestart ? ', restart pending' : ''})
            </span>
          </>
        )}
        <span className="kv-label">{t.fpsAvg} / P05 / Min</span>
        <span className="kv-val">
          {metrics ? `${metrics.avgFps.toFixed(1)} / ${metrics.p05Fps.toFixed(1)} / ${metrics.minFps.toFixed(1)}` : '—'}
        </span>
        <span className="kv-label">
          {t.drawCalls} / {t.triangles}
        </span>
        <span className="kv-val">{metrics ? `${metrics.drawCalls} / ${metrics.triangles}` : '—'}</span>
        <span className="kv-label">{t.keyLatency}</span>
        <span className="kv-val">{keyLatencyMs !== null ? `${keyLatencyMs} ms` : '—'}</span>
      </div>
    </div>
  );
}
