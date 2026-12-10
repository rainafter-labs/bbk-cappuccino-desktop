import { PanelButton, PanelSwitch, RangeSlider, StatusText } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface PeripheralControlsProps {
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  onToggleSd: () => void;
  onPickSdImage: () => void;
}

export function PeripheralControls({ onSetPowerEnv, onToggleSd, onPickSdImage }: PeripheralControlsProps) {
  const t = MESSAGES[useAppStore((s) => s.locale)];
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const batteryPct = useEmulatorStore((s) => s.batteryPct);
  const chargerConnected = useEmulatorStore((s) => s.chargerConnected);
  const headsetConnected = useEmulatorStore((s) => s.headsetConnected);
  const sdMounted = useEmulatorStore((s) => s.sdMounted);
  const sdImage = useEmulatorStore((s) => s.sdImage);
  const sdRequiresReset = useEmulatorStore((s) => s.sdRequiresReset);
  const cameraActive = useEmulatorStore((s) => s.cameraActive);
  const sdLabel = sdImage ? (sdImage.split(/[/\\]/).pop() ?? sdImage) : 'virtual-sd.img';

  return (
    <>
      <section className="lg-group">
        <div className="lg-group-header">
          <h3 className="lg-group-title">{t.peripheralsBtn}</h3>
          <StatusText tone={cameraActive ? 'ok' : 'neutral'} dot>
            {cameraActive ? t.cameraActiveLabel : t.cameraStandbyLabel}
          </StatusText>
        </div>
        <div className="lg-group-list">
          <PanelSwitch
            label={t.chargerLabel}
            checked={chargerConnected}
            description={chargerConnected ? t.chargerOnDesc : t.chargerOffDesc}
            onChange={(charger) => onSetPowerEnv({ charger })}
          />
          <PanelSwitch
            label={t.headsetLabel}
            checked={headsetConnected}
            description={headsetConnected ? t.headsetOnDesc : t.headsetOffDesc}
            onChange={(headset) => onSetPowerEnv({ headset })}
          />
          <RangeSlider
            size="sm"
            label={t.batteryLevelLabel}
            value={batteryPct}
            min={5}
            max={100}
            step={5}
            onChange={(value) => onSetPowerEnv({ batteryPct: value })}
          />
        </div>
      </section>

      <section className="lg-group">
        <div className="lg-group-header">
          <h3 className="lg-group-title">{t.sdCardTitle}</h3>
        </div>
        <div className="lg-group-list">
          <div className="lg-row">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-neutral-900">
                {sdMounted ? sdLabel : t.sdNotMounted}
              </div>
              {sdMounted && (
                <div className="muted-subtitle">
                  {t.sdMountedPrefix}
                  {sdRequiresReset ? ` · ${t.sdPendingReset}` : ''}
                </div>
              )}
            </div>
            <div className="lg-action-row shrink-0">
              <PanelButton size="xs" variant={sdMounted ? 'destructive' : 'quiet'} onClick={onToggleSd}>
                {sdMounted ? t.sdEjectBtn : t.sdInsertBtn}
              </PanelButton>
              <PanelButton size="xs" onClick={onPickSdImage}>
                {t.sdPickFileBtn}
              </PanelButton>
            </div>
          </div>
        </div>
      </section>

      <section className="lg-group">
        <div className="lg-group-header">
          <h3 className="lg-group-title">{t.bootOptionsTitle}</h3>
        </div>
        <div className="lg-group-list">
          <PanelSwitch
            label={t.optVirtualSim}
            checked={bootOptions.virtualSim}
            onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: checked } })}
          />
          <PanelSwitch
            label={t.optEnableNet}
            checked={bootOptions.enableNet}
            onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: checked } })}
          />
        </div>
        <small className="muted-subtitle">{t.bootFlagsHint}</small>
      </section>
    </>
  );
}
