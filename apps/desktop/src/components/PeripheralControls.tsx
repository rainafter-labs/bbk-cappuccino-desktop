import { Action, RangeSlider, StatusText, Switch } from '@bbk-cappuccino/ui';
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
    <div className="glass-section">
      <StatusText tone={cameraActive ? 'ok' : 'neutral'} dot>
        {cameraActive ? t.cameraActiveLabel : t.cameraStandbyLabel}
      </StatusText>
      <Switch
        size="sm"
        labelSide="left"
        label={t.chargerLabel}
        checked={chargerConnected}
        description={chargerConnected ? t.chargerOnDesc : t.chargerOffDesc}
        onChange={(charger) => onSetPowerEnv({ charger })}
      />
      <Switch
        size="sm"
        labelSide="left"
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
      <section className="glass-section">
        <h3>{t.sdCardTitle}</h3>
        <small className="muted-subtitle">
          {sdMounted ? `${t.sdMountedPrefix}: ${sdLabel}` : t.sdNotMounted}
          {sdRequiresReset ? ` · ${t.sdPendingReset}` : ''}
        </small>
        <div className="row">
          <Action size="sm" emphasis={sdMounted ? 'danger' : undefined} onClick={onToggleSd}>
            {sdMounted ? t.sdEjectBtn : t.sdInsertBtn}
          </Action>
          <Action size="sm" onClick={onPickSdImage}>
            {t.sdPickFileBtn}
          </Action>
        </div>
      </section>
      <Switch
        label={t.optVirtualSim}
        labelSide="left"
        size="sm"
        checked={bootOptions.virtualSim}
        onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: checked } })}
      />
      <Switch
        label={t.optEnableNet}
        labelSide="left"
        size="sm"
        checked={bootOptions.enableNet}
        onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: checked } })}
      />
      <small className="muted-subtitle">{t.bootFlagsHint}</small>
    </div>
  );
}
