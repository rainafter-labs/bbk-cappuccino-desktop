import { StatusNotice } from '@bbk-cappuccino/ui';
import { RenderControlsCard } from '@/components/RenderControlsCard';
import { RuntimeMetricsCard } from '@/components/RuntimeMetricsCard';
import { SmokeTestsCard } from '@/components/SmokeTestsCard';
import { TransportControlsCard } from '@/components/TransportControlsCard';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface DiagnosticsSettingsSectionProps {
  isTauriEnv: boolean;
  benchmarkSpin: boolean;
  onRunBench: () => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootCurrentFirmware: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

/** 统一设置页「诊断」页签：5 秒基准、运行信息、内核控制、硬件检测与日志 */
export function DiagnosticsSettingsSection({
  isTauriEnv,
  benchmarkSpin,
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

  return (
    <>
      {loadError && <StatusNotice tone="danger">{loadError}</StatusNotice>}

      <RenderControlsCard t={t} benchmarkSpin={benchmarkSpin} onRunBench={onRunBench} />

      <RuntimeMetricsCard t={t} runtimeInfo={runtimeInfo} keyLatencyMs={keyLatencyMs} />

      <TransportControlsCard
        t={t}
        isTauriEnv={isTauriEnv}
        transportMode={transportMode}
        runtimeInfo={runtimeInfo}
        sidecarConnected={sidecarConnected}
        sidecarBooted={sidecarBooted}
        pingRttMs={pingRttMs}
        statsText={statsText}
        onTransportModeChange={setTransportMode}
        onConnectSidecar={onConnectSidecar}
        onPing={onPing}
        hasFirmwareDir={Boolean(firmwareDir)}
        onRestartSidecar={onRestartSidecar}
        onStopSidecar={onStopSidecar}
        onBootCurrentFirmware={onBootCurrentFirmware}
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
  );
}
