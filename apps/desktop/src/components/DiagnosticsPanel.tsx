import { useState } from 'react';
import { Action, GlassCard, GlassTabs, panelOptics } from '@bbk-cappuccino/ui';
import { PeripheralControls, type PeripheralControlsProps } from '@/components/PeripheralControls';
import type { I518Variant } from '@bbk-cappuccino/device-i518';
import type { QualityTier, SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { RenderControlsCard } from '@/components/RenderControlsCard';
import { RuntimeMetricsCard } from '@/components/RuntimeMetricsCard';
import { SmokeTestsCard } from '@/components/SmokeTestsCard';
import { TransportControlsCard } from '@/components/TransportControlsCard';
import { MESSAGES, type Locale } from '@/i18n';
import type { RuntimeInfo, TransportMode } from '@/types';

export interface DiagnosticsPanelProps extends PeripheralControlsProps {
  onClose: () => void;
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
  onClose,
  ...peripherals
}: DiagnosticsPanelProps) {
  const [tab, setTab] = useState<'hardware' | 'diagnostics'>('hardware');
  return (
    <aside className="glass-inspector" aria-label={t.peripheralsAndDiagnostics}>
      <GlassCard tint={0.42} blur={15} optics={panelOptics} className="glass-inspector-card rounded-[25px]">
        <div className="glass-inspector-body">
          <div className="panel-header">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>{t.peripheralsAndDiagnostics}</h2>
              <Action size="sm" aria-label={t.closeBtn} className="glass-inspector-close" onClick={onClose}>
                ×
              </Action>
            </div>
          </div>

          <GlassTabs
            size="sm"
            className="glass-panel-tabs"
            aria-label={t.peripheralsAndDiagnostics}
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'hardware', label: t.peripheralsBtn },
              { value: 'diagnostics', label: t.expand },
            ]}
          />
          {tab === 'hardware' ? (
            <PeripheralControls {...peripherals} />
          ) : (
            <>
              {loadError && <div className="error-banner">{loadError}</div>}

              <Action size="sm" onClick={onToggleLocale}>
                {locale === 'zh-CN' ? 'EN' : '中文'}
              </Action>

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
            </>
          )}
        </div>
      </GlassCard>
    </aside>
  );
}
