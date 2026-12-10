import { Action } from '@bbk-cappuccino/ui';
import { MESSAGES, type Locale } from '@/i18n';
import type { RuntimeInfo, TransportMode } from '@/types';

export interface TransportControlsCardProps {
  t: (typeof MESSAGES)[Locale];
  isTauriEnv: boolean;
  transportMode: TransportMode;
  runtimeInfo: RuntimeInfo | null;
  sidecarConnected: boolean;
  sidecarBooted: boolean;
  pingRttMs: number | null;
  statsText: string;
  onTransportModeChange: (mode: TransportMode) => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootDefault: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

/** 渲染 Mock/Sidecar 模式切换、Sidecar 进程控制与运行态启停卡片 */
export function TransportControlsCard({
  t,
  isTauriEnv,
  transportMode,
  runtimeInfo,
  sidecarConnected,
  sidecarBooted,
  pingRttMs,
  statsText,
  onTransportModeChange,
  onConnectSidecar,
  onPing,
  onRestartSidecar,
  onStopSidecar,
  onBootDefault,
  onPickFirmwareAndBoot,
  onRunControl,
}: TransportControlsCardProps) {
  return (
    <div className="card">
      <div className="card-title">{t.transport}</div>
      <div className="row">
        <Action
          size="sm"
          aria-pressed={transportMode === 'mock'}
          type="button"
          onClick={() => onTransportModeChange('mock')}
        >
          {t.mockMode}
        </Action>
        <Action
          size="sm"
          aria-pressed={transportMode === 'tauri'}
          type="button"
          disabled={!isTauriEnv}
          onClick={() => onTransportModeChange('tauri')}
        >
          {t.sidecarMode}
        </Action>
      </div>

      {transportMode === 'tauri' && isTauriEnv && (
        <>
          <div className="row">
            <Action size="sm" type="button" onClick={() => void onConnectSidecar()}>
              {t.connectSidecar}
            </Action>
            <Action size="sm" type="button" disabled={!sidecarConnected} onClick={() => void onPing()}>
              {t.pingBtn}
            </Action>
            <Action size="sm" type="button" onClick={() => void onRestartSidecar()}>
              {t.restartSidecar}
            </Action>
            <Action size="sm" type="button" onClick={() => void onStopSidecar()}>
              {t.stopSidecar}
            </Action>
          </div>
          <div className="row">
            {runtimeInfo?.launch.defaultFirmwareAvailable && (
              <Action size="sm" type="button" onClick={() => void onBootDefault()}>
                {t.bootDefault}
              </Action>
            )}
            <Action size="sm" type="button" onClick={() => void onPickFirmwareAndBoot()}>
              {t.pickFirmwareDir}
            </Action>
          </div>
          {!runtimeInfo?.launch.defaultFirmwareAvailable && (
            <div style={{ fontSize: '11px', color: '#99a7bd' }}>{t.noFirmwareNote}</div>
          )}
        </>
      )}

      <div className="row">
        <Action size="sm" type="button" onClick={() => onRunControl('pause')}>
          {t.pause}
        </Action>
        <Action size="sm" type="button" onClick={() => onRunControl('resume')}>
          {t.resume}
        </Action>
        <Action size="sm" type="button" onClick={() => onRunControl('reset')}>
          {t.reset}
        </Action>
        <span className="kv-val">
          {pingRttMs !== null ? `RTT=${pingRttMs}ms | ` : ''}
          {statsText}
          {sidecarBooted ? ' [BOOTED]' : ''}
        </span>
      </div>
    </div>
  );
}
