import { StatusNotice, StatusText } from '@bbk-cappuccino/ui';
import {
  SettingsActionRow,
  SettingsGroup,
  SettingsInfoRow,
  SettingsNavRow,
} from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES, type Locale } from '@/i18n';
import type { RuntimeInfo, TransportMode } from '@/types';

export interface TransportControlsCardProps {
  mode: 'summary' | 'subpage';
  t: (typeof MESSAGES)[Locale];
  isTauriEnv: boolean;
  highlightAnchor?: string | null;
  transportMode: TransportMode;
  runtimeInfo: RuntimeInfo | null;
  sidecarConnected: boolean;
  sidecarBooted: boolean;
  pingRttMs: number | null;
  statsText: string;
  hasFirmwareDir: boolean;
  onOpenTransportSubpage?: () => void;
  onOpenKernelSubpage?: () => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootCurrentFirmware: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

/** 渲染运行模式切换、真机内核控制二级页与运行态启停（纯 iOS 分组行，无 Liquid Glass 按钮组） */
export function TransportControlsCard({
  mode,
  t,
  isTauriEnv,
  highlightAnchor,
  transportMode,
  runtimeInfo,
  sidecarConnected,
  sidecarBooted,
  pingRttMs,
  statsText,
  hasFirmwareDir,
  onOpenTransportSubpage,
  onOpenKernelSubpage,
  onConnectSidecar,
  onPing,
  onRestartSidecar,
  onStopSidecar,
  onBootCurrentFirmware,
  onPickFirmwareAndBoot,
  onRunControl,
}: TransportControlsCardProps) {
  const statusSummary = `${pingRttMs !== null ? `RTT ${pingRttMs}ms · ` : ''}${statsText}${
    sidecarBooted ? ' · booted' : ''
  }`;

  if (mode === 'subpage') {
    return (
      <>
        {runtimeInfo?.launchError && <StatusNotice tone="danger">{runtimeInfo.launchError}</StatusNotice>}

        <SettingsGroup title={t.sidecarMode} footer={statusSummary}>
          <SettingsInfoRow
            label={t.kernelStatusLabel}
            value={
              <StatusText tone={sidecarConnected ? 'ok' : 'neutral'} dot>
                {sidecarConnected ? t.kernelConnectedLabel : t.kernelDisconnectedLabel}
              </StatusText>
            }
          />
          {pingRttMs !== null && <SettingsInfoRow label={t.pingBtn} value={`${pingRttMs} ms`} mono />}
        </SettingsGroup>

        <SettingsGroup title={t.kernelConnectionGroup}>
          <SettingsActionRow label={t.connectSidecar} tone="accent" onClick={() => void onConnectSidecar()} />
          <SettingsActionRow
            label={t.pingBtn}
            tone="accent"
            disabled={!sidecarConnected}
            onClick={() => void onPing()}
          />
          <SettingsActionRow label={t.restartSidecar} tone="accent" onClick={() => void onRestartSidecar()} />
          <SettingsActionRow label={t.stopSidecar} tone="danger" onClick={() => void onStopSidecar()} />
        </SettingsGroup>

        <SettingsGroup title={t.firmwareTab} footer={!hasFirmwareDir ? t.noFirmwareNote : undefined}>
          {hasFirmwareDir && (
            <SettingsActionRow
              label={t.bootCurrentFirmware}
              tone="accent"
              onClick={() => void onBootCurrentFirmware()}
            />
          )}
          <SettingsActionRow label={t.pickFirmwareDir} tone="accent" onClick={() => void onPickFirmwareAndBoot()} />
        </SettingsGroup>
      </>
    );
  }

  return (
    <SettingsGroup
      title={t.transport}
      anchor="diagnostics-transport"
      highlighted={highlightAnchor === 'diagnostics-transport'}
      footer={statusSummary}
    >
      {runtimeInfo?.launchError && (
        <div className="ios-inline-alert" role="status">
          {runtimeInfo.launchError}
        </div>
      )}
      <SettingsNavRow
        label={t.transport}
        value={transportMode === 'tauri' ? t.sidecarMode : t.mockMode}
        onClick={() => onOpenTransportSubpage?.()}
      />
      {transportMode === 'tauri' && isTauriEnv && (
        <SettingsNavRow
          label={t.kernelControlsTitle}
          value={
            <StatusText tone={sidecarConnected ? 'ok' : 'neutral'} dot>
              {sidecarConnected ? t.kernelConnectedLabel : t.kernelDisconnectedLabel}
            </StatusText>
          }
          onClick={() => onOpenKernelSubpage?.()}
        />
      )}
      <div className="ios-run-controls-row" role="group" aria-label={t.runtimeControls}>
        <button type="button" className="ios-run-control-btn" onClick={() => onRunControl('pause')}>
          {t.pause}
        </button>
        <button type="button" className="ios-run-control-btn" onClick={() => onRunControl('resume')}>
          {t.resume}
        </button>
        <button type="button" className="ios-run-control-btn" data-tone="danger" onClick={() => onRunControl('reset')}>
          {t.reset}
        </button>
      </div>
    </SettingsGroup>
  );
}
