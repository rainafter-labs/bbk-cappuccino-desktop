import { StatusNotice } from '@bbk-cappuccino/ui';
import { RenderControlsCard } from '@/components/RenderControlsCard';
import { RuntimeMetricsCard } from '@/components/RuntimeMetricsCard';
import { SmokeTestsCard } from '@/components/SmokeTestsCard';
import { TransportControlsCard } from '@/components/TransportControlsCard';
import {
  SettingsCheckList,
  SettingsGroup,
  SettingsNavRow,
  type SettingsSubpageId,
} from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { TransportMode } from '@/types';

export interface DiagnosticsSettingsSectionProps {
  isTauriEnv: boolean;
  benchmarkSpin: boolean;
  subpage?: SettingsSubpageId | null;
  highlightAnchor?: string | null;
  onNavigateSubpage?: (subpage: SettingsSubpageId) => void;
  onRunBench: () => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootCurrentFirmware: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

/** 统一设置页「诊断与内核」页签：运行模式与内核二级页、性能基准、运行信息、硬件检测与独立日志二级页 */
export function DiagnosticsSettingsSection({
  isTauriEnv,
  benchmarkSpin,
  subpage = null,
  highlightAnchor,
  onNavigateSubpage,
  onRunBench,
  onConnectSidecar,
  onPing,
  onRestartSidecar,
  onStopSidecar,
  onBootCurrentFirmware,
  onPickFirmwareAndBoot,
  onRunControl,
}: DiagnosticsSettingsSectionProps) {
  const locale = useAppStore((s) => s.locale);
  const firmwareDir = useAppStore((s) => s.firmwareDir);
  const loadError = useEmulatorStore((s) => s.loadError);
  const runtimeInfo = useEmulatorStore((s) => s.runtimeInfo);
  const keyLatencyMs = useEmulatorStore((s) => s.keyLatencyMs);
  const transportMode = useEmulatorStore((s) => s.transportMode);
  const sidecarConnected = useEmulatorStore((s) => s.sidecarConnected);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);
  const pingRttMs = useEmulatorStore((s) => s.pingRttMs);
  const statsText = useEmulatorStore((s) => s.statsText);
  const logs = useEmulatorStore((s) => s.logs);
  const setTransportMode = useEmulatorStore((s) => s.setTransportMode);

  const t = MESSAGES[locale];

  if (subpage === 'transport-mode') {
    return (
      <section className="ios-group">
        <SettingsCheckList<TransportMode>
          ariaLabel={t.transport}
          value={transportMode}
          onChange={(next) => {
            if (next === 'tauri' && !isTauriEnv) return;
            setTransportMode(next);
          }}
          options={[
            { value: 'mock', label: t.mockMode },
            { value: 'tauri', label: t.sidecarMode, disabled: !isTauriEnv },
          ]}
        />
      </section>
    );
  }

  if (subpage === 'kernel-controls') {
    return (
      <TransportControlsCard
        mode="subpage"
        t={t}
        isTauriEnv={isTauriEnv}
        transportMode={transportMode}
        runtimeInfo={runtimeInfo}
        sidecarConnected={sidecarConnected}
        sidecarBooted={sidecarBooted}
        pingRttMs={pingRttMs}
        statsText={statsText}
        hasFirmwareDir={Boolean(firmwareDir)}
        onConnectSidecar={onConnectSidecar}
        onPing={onPing}
        onRestartSidecar={onRestartSidecar}
        onStopSidecar={onStopSidecar}
        onBootCurrentFirmware={onBootCurrentFirmware}
        onPickFirmwareAndBoot={onPickFirmwareAndBoot}
        onRunControl={onRunControl}
      />
    );
  }

  if (subpage === 'logs') {
    return (
      <div className="ios-logs-subpage">
        {logs.length === 0 ? (
          <div className="ios-logs-empty">{t.logsEmpty}</div>
        ) : (
          logs.map((line, idx) => (
            <div key={`${idx}-${line}`} className="ios-logs-line">
              {line}
            </div>
          ))
        )}
      </div>
    );
  }

  const logsSummary = logs.length > 0 ? t.logsCountLabel.replace('{count}', String(logs.length)) : t.logsEmpty;

  return (
    <>
      {loadError && <StatusNotice tone="danger">{loadError}</StatusNotice>}

      <TransportControlsCard
        mode="summary"
        t={t}
        isTauriEnv={isTauriEnv}
        highlightAnchor={highlightAnchor}
        transportMode={transportMode}
        runtimeInfo={runtimeInfo}
        sidecarConnected={sidecarConnected}
        sidecarBooted={sidecarBooted}
        pingRttMs={pingRttMs}
        statsText={statsText}
        hasFirmwareDir={Boolean(firmwareDir)}
        onOpenTransportSubpage={() => onNavigateSubpage?.('transport-mode')}
        onOpenKernelSubpage={() => onNavigateSubpage?.('kernel-controls')}
        onConnectSidecar={onConnectSidecar}
        onPing={onPing}
        onRestartSidecar={onRestartSidecar}
        onStopSidecar={onStopSidecar}
        onBootCurrentFirmware={onBootCurrentFirmware}
        onPickFirmwareAndBoot={onPickFirmwareAndBoot}
        onRunControl={onRunControl}
      />

      <RenderControlsCard
        t={t}
        benchmarkSpin={benchmarkSpin}
        highlightAnchor={highlightAnchor}
        onRunBench={onRunBench}
      />

      <RuntimeMetricsCard
        t={t}
        runtimeInfo={runtimeInfo}
        keyLatencyMs={keyLatencyMs}
        highlightAnchor={highlightAnchor}
      />

      <SmokeTestsCard t={t} highlightAnchor={highlightAnchor} />

      <SettingsGroup title={t.logsTitle} anchor="diagnostics-logs" highlighted={highlightAnchor === 'diagnostics-logs'}>
        <SettingsNavRow label={t.logsTitle} value={logsSummary} onClick={() => onNavigateSubpage?.('logs')} />
      </SettingsGroup>
    </>
  );
}
