import { StatusText, Switch } from '@bbk-cappuccino/ui';
import { Zap } from '@/components/icons/settingsIcons';
import { IosGreenSlider, SettingsGroup, SettingsInfoRow } from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface PeripheralsSettingsSectionProps {
  highlightAnchor?: string | null;
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
}

/**
 * 「电池与外设」详情页：单行绿色真实电池滑动条 + 硬件外设开关与摄像头状态。
 */
export function PeripheralsSettingsSection({ highlightAnchor, onSetPowerEnv }: PeripheralsSettingsSectionProps) {
  const locale = useAppStore((s) => s.locale);
  const powerEnv = useAppStore((s) => s.powerEnv);
  const cameraActive = useEmulatorStore((s) => s.cameraActive);

  const t = MESSAGES[locale];
  const pct = Math.max(5, Math.min(100, powerEnv.batteryPct));

  return (
    <>
      <SettingsGroup
        title={t.peripheralsBatteryTitle}
        anchor="peripherals-battery"
        highlighted={highlightAnchor === 'peripherals-battery'}
      >
        <div className="ios-battery-card-body">
          <div className="flex items-end justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[30px] font-bold leading-none tracking-tight tabular-nums">{pct}%</span>
              <span
                className={`inline-flex items-center gap-1 text-[12.5px] font-medium ${
                  powerEnv.charger ? 'text-[#1e9e42]' : 'opacity-60'
                }`}
              >
                {powerEnv.charger && <Zap size={13} fill="currentColor" strokeWidth={2} aria-hidden="true" />}
                {powerEnv.charger ? t.peripheralsChargingBadge : t.peripheralsBatteryBadge}
              </span>
            </div>
            <span className="text-[12px] font-medium opacity-50">{t.batteryLevelLabel}</span>
          </div>

          <IosGreenSlider
            value={pct}
            min={5}
            max={100}
            step={5}
            ariaLabel={t.batteryLevelLabel}
            onChange={(value) => onSetPowerEnv({ batteryPct: value })}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t.peripheralsDevicesTitle}
        anchor="peripherals-devices"
        highlighted={highlightAnchor === 'peripherals-devices'}
        footer={t.peripheralsFooterHint}
      >
        <Switch
          size="sm"
          labelSide="left"
          color="#34c759"
          label={t.chargerLabel}
          checked={powerEnv.charger}
          description={powerEnv.charger ? t.chargerOnDesc : t.chargerOffDesc}
          onChange={(charger) => onSetPowerEnv({ charger })}
        />
        <Switch
          size="sm"
          labelSide="left"
          color="#34c759"
          label={t.headsetLabel}
          checked={powerEnv.headset}
          description={powerEnv.headset ? t.headsetOnDesc : t.headsetOffDesc}
          onChange={(headset) => onSetPowerEnv({ headset })}
        />
        <SettingsInfoRow
          label={t.peripheralsCameraLabel}
          description={t.peripheralsCameraDesc}
          value={
            <StatusText tone={cameraActive ? 'ok' : 'neutral'} dot>
              {cameraActive ? t.cameraActiveLabel : t.cameraStandbyLabel}
            </StatusText>
          }
        />
      </SettingsGroup>
    </>
  );
}
