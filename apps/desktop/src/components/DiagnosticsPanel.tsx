import { useId, useState } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassTabs,
  StatusNotice,
} from '@bbk-cappuccino/ui';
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
  open: boolean;
  onClose: () => void;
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

/** 外设与诊断居中模态框（与偏好设置、固件管理保持统一视觉与交互） */
export function DiagnosticsPanel({
  open,
  onClose,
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
  ...peripherals
}: DiagnosticsPanelProps) {
  const headingId = useId();
  const [tab, setTab] = useState<'hardware' | 'diagnostics'>('hardware');

  return (
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setTab('hardware');
          onClose();
        }
      }}
    >
      <GlassDialogContent
        inline
        className="w-[min(38rem,calc(100%-2rem))]!"
        initialFocus={() => document.getElementById(headingId)}
        finalFocus={() => document.getElementById('more-control')}
      >
        <GlassDialogTitle id={headingId} tabIndex={-1} className="outline-none">
          {t.peripheralsAndDiagnostics}
        </GlassDialogTitle>
        <GlassDialogDescription>{t.diagnosticsSubtitle}</GlassDialogDescription>

        <div className="flex shrink-0 justify-center">
          <GlassTabs
            size="md"
            aria-label={t.peripheralsAndDiagnostics}
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'hardware', label: t.peripheralsBtn },
              { value: 'diagnostics', label: t.expand },
            ]}
          />
        </div>

        <div className="lg-scroll-area flex flex-col gap-4">
          {tab === 'hardware' ? (
            <PeripheralControls {...peripherals} />
          ) : (
            <>
              {loadError && <StatusNotice tone="danger">{loadError}</StatusNotice>}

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

              <section className="lg-group">
                <div className="lg-group-header">
                  <h3 className="lg-group-title">{t.logsTitle}</h3>
                </div>
                <div className="log-box">
                  {logs.length === 0 ? t.logsEmpty : logs.map((line, idx) => <div key={`${idx}-${line}`}>{line}</div>)}
                </div>
              </section>
            </>
          )}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose variant="solid">{t.done}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
