import type { I518Variant } from '@bbk-cappuccino/device-i518';
import type { QualityTier, SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { RenderControlsCard } from '@/components/RenderControlsCard';
import { RuntimeMetricsCard } from '@/components/RuntimeMetricsCard';
import { SmokeTestsCard } from '@/components/SmokeTestsCard';
import { TransportControlsCard } from '@/components/TransportControlsCard';
import { MESSAGES, type Locale } from '@/i18n';
import type { RuntimeInfo, TransportMode } from '@/types';

export interface DiagnosticsPanelProps {
  locale: Locale;
  t: (typeof MESSAGES)[Locale];
  loadError: string | null;
  variant: I518Variant;
  quality: QualityTier;
  benchmarkSpin: boolean;
  runtimeInfo: RuntimeInfo | null;
  metrics: SceneBenchmarkMetrics | null;
  keyLatencyMs: number | null;
  isTauriEnv: boolean;
  transportMode: TransportMode;
  sidecarConnected: boolean;
  sidecarBooted: boolean;
  pingRttMs: number | null;
  statsText: string;
  logs: string[];
  onToggleLocale: () => void;
  onVariantChange: (variant: I518Variant) => void;
  onQualityChange: (tier: QualityTier) => void;
  onRunBench: () => void;
  onTransportModeChange: (mode: TransportMode) => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootDefault: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

/** 桌面壳右侧高级诊断抽屉（默认收起，保留 P0 帧率基准、Sidecar 调试与冒烟入口） */
export function DiagnosticsPanel({
  locale,
  t,
  loadError,
  variant,
  quality,
  benchmarkSpin,
  runtimeInfo,
  metrics,
  keyLatencyMs,
  isTauriEnv,
  transportMode,
  sidecarConnected,
  sidecarBooted,
  pingRttMs,
  statsText,
  logs,
  onToggleLocale,
  onVariantChange,
  onQualityChange,
  onRunBench,
  onTransportModeChange,
  onConnectSidecar,
  onPing,
  onRestartSidecar,
  onStopSidecar,
  onBootDefault,
  onPickFirmwareAndBoot,
  onRunControl,
}: DiagnosticsPanelProps) {
  return (
    <aside className="side-panel">
      <div className="panel-header">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h1>{t.title}</h1>
          <button className="btn" type="button" onClick={onToggleLocale}>
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </button>
        </div>
        <p>{t.subtitle}</p>
      </div>

      {loadError && <div className="error-banner">{loadError}</div>}

      <RenderControlsCard
        t={t}
        variant={variant}
        quality={quality}
        benchmarkSpin={benchmarkSpin}
        onVariantChange={onVariantChange}
        onQualityChange={onQualityChange}
        onRunBench={onRunBench}
      />

      <RuntimeMetricsCard t={t} runtimeInfo={runtimeInfo} metrics={metrics} keyLatencyMs={keyLatencyMs} />

      <TransportControlsCard
        t={t}
        isTauriEnv={isTauriEnv}
        transportMode={transportMode}
        runtimeInfo={runtimeInfo}
        sidecarConnected={sidecarConnected}
        sidecarBooted={sidecarBooted}
        pingRttMs={pingRttMs}
        statsText={statsText}
        onTransportModeChange={onTransportModeChange}
        onConnectSidecar={onConnectSidecar}
        onPing={onPing}
        onRestartSidecar={onRestartSidecar}
        onStopSidecar={onStopSidecar}
        onBootDefault={onBootDefault}
        onPickFirmwareAndBoot={onPickFirmwareAndBoot}
        onRunControl={onRunControl}
      />

      <SmokeTestsCard t={t} />

      <div className="log-box">
        {logs.length === 0 ? 'Logs...' : logs.map((line, idx) => <div key={`${idx}-${line}`}>{line}</div>)}
      </div>
    </aside>
  );
}
