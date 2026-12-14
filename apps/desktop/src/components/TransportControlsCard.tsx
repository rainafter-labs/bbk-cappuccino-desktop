import { GlassTabs, PanelButton } from '@bbk-cappuccino/ui';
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

/** 渲染运行模式切换、内核连接控制与运行态启停分组 */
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
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.transport}</h3>
      </div>
      <div className="lg-group-list">
        {runtimeInfo?.launchError && <p role="status">{runtimeInfo.launchError}</p>}
        <div className="lg-row">
          <span className="text-[13px] font-medium text-neutral-900">{t.transport}</span>
          <GlassTabs<TransportMode>
            size="sm"
            aria-label={t.transport}
            value={transportMode}
            onValueChange={(next) => {
              if (next === 'tauri' && !isTauriEnv) return;
              onTransportModeChange(next);
            }}
            options={[
              { value: 'mock', label: t.mockMode },
              { value: 'tauri', label: t.sidecarMode },
            ]}
          />
        </div>

        {transportMode === 'tauri' && isTauriEnv && (
          <div className="lg-row-stack">
            <div className="lg-action-row">
              <PanelButton size="xs" onClick={() => void onConnectSidecar()}>
                {t.connectSidecar}
              </PanelButton>
              <PanelButton size="xs" disabled={!sidecarConnected} onClick={() => void onPing()}>
                {t.pingBtn}
              </PanelButton>
              <PanelButton size="xs" onClick={() => void onRestartSidecar()}>
                {t.restartSidecar}
              </PanelButton>
              <PanelButton size="xs" variant="destructive" onClick={() => void onStopSidecar()}>
                {t.stopSidecar}
              </PanelButton>
            </div>
            <div className="lg-action-row">
              {runtimeInfo?.launch?.defaultFirmwareAvailable && (
                <PanelButton size="xs" onClick={() => void onBootDefault()}>
                  {t.bootDefault}
                </PanelButton>
              )}
              <PanelButton size="xs" onClick={() => void onPickFirmwareAndBoot()}>
                {t.pickFirmwareDir}
              </PanelButton>
            </div>
            {!runtimeInfo?.launch?.defaultFirmwareAvailable && (
              <small className="muted-subtitle">{t.noFirmwareNote}</small>
            )}
          </div>
        )}

        <div className="lg-row-stack">
          <div className="lg-action-row">
            <PanelButton size="xs" onClick={() => onRunControl('pause')}>
              {t.pause}
            </PanelButton>
            <PanelButton size="xs" onClick={() => onRunControl('resume')}>
              {t.resume}
            </PanelButton>
            <PanelButton size="xs" onClick={() => onRunControl('reset')}>
              {t.reset}
            </PanelButton>
          </div>
          <span className="mono-small">
            {pingRttMs !== null ? `RTT ${pingRttMs}ms · ` : ''}
            {statsText}
            {sidecarBooted ? ' · booted' : ''}
          </span>
        </div>
      </div>
    </section>
  );
}
