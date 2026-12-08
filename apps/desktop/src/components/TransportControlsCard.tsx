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
        <button
          className={`btn ${transportMode === 'mock' ? 'active' : ''}`}
          type="button"
          onClick={() => onTransportModeChange('mock')}
        >
          {t.mockMode}
        </button>
        <button
          className={`btn ${transportMode === 'tauri' ? 'active' : ''}`}
          type="button"
          disabled={!isTauriEnv}
          onClick={() => onTransportModeChange('tauri')}
        >
          {t.sidecarMode}
        </button>
      </div>

      {transportMode === 'tauri' && isTauriEnv && (
        <>
          <div className="row">
            <button className="btn" type="button" onClick={() => void onConnectSidecar()}>
              {t.connectSidecar}
            </button>
            <button className="btn" type="button" disabled={!sidecarConnected} onClick={() => void onPing()}>
              {t.pingBtn}
            </button>
            <button className="btn" type="button" onClick={() => void onRestartSidecar()}>
              {t.restartSidecar}
            </button>
            <button className="btn" type="button" onClick={() => void onStopSidecar()}>
              {t.stopSidecar}
            </button>
          </div>
          <div className="row">
            {runtimeInfo?.launch.defaultFirmwareAvailable && (
              <button className="btn" type="button" onClick={() => void onBootDefault()}>
                {t.bootDefault}
              </button>
            )}
            <button className="btn" type="button" onClick={() => void onPickFirmwareAndBoot()}>
              {t.pickFirmwareDir}
            </button>
          </div>
          {!runtimeInfo?.launch.defaultFirmwareAvailable && (
            <div style={{ fontSize: '11px', color: '#99a7bd' }}>{t.noFirmwareNote}</div>
          )}
        </>
      )}

      <div className="row">
        <button className="btn" type="button" onClick={() => onRunControl('pause')}>
          {t.pause}
        </button>
        <button className="btn" type="button" onClick={() => onRunControl('resume')}>
          {t.resume}
        </button>
        <button className="btn" type="button" onClick={() => onRunControl('reset')}>
          {t.reset}
        </button>
        <span className="kv-val">
          {pingRttMs !== null ? `RTT=${pingRttMs}ms | ` : ''}
          {statsText}
          {sidecarBooted ? ' [BOOTED]' : ''}
        </span>
      </div>
    </div>
  );
}
