import { RangeSlider, StatusText, Switch } from '@bbk-cappuccino/ui';
import { Zap } from '@/components/icons/settingsIcons';
import { SettingsGroup, SettingsInfoRow } from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES } from '@/i18n';
import { resolveEffectiveTheme, useAppStore, useResolvedLocale } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface PeripheralsSettingsSectionProps {
  highlightAnchor?: string | null;
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
}

/**
 * 「电池与外设」详情页：单行绿色真实电池滑动条 + 硬件外设开关与摄像头状态。
 */
export function PeripheralsSettingsSection({ highlightAnchor, onSetPowerEnv }: PeripheralsSettingsSectionProps) {
  const locale = useResolvedLocale();
  const theme = useAppStore((s) => s.theme);
  const systemTheme = useAppStore((s) => s.systemTheme);
  const powerEnv = useAppStore((s) => s.powerEnv);
  const cameraActive = useEmulatorStore((s) => s.cameraActive);

  const t = MESSAGES[locale];
  const resolvedTheme = resolveEffectiveTheme(theme, systemTheme);
  const greenHex = resolvedTheme === 'dark' ? '#30d158' : '#34c759';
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
                  powerEnv.charger ? 'text-[#1e9e42] dark:text-[#30d158]' : 'opacity-60'
                }`}
              >
                {powerEnv.charger && <Zap size={13} fill="currentColor" strokeWidth={2} aria-hidden="true" />}
                {powerEnv.charger ? t.peripheralsChargingBadge : t.peripheralsBatteryBadge}
              </span>
            </div>
            <span className="text-[12px] font-medium opacity-50">{t.batteryLevelLabel}</span>
          </div>

          {/* Why: 使用官方 Liquid Glass RangeSlider（独立 WebGL2 控件运行时，不走 dom-snapshot，
              配合父级 .ios-group-card 的 --glass-surface 杜绝穿透弹窗底层），以绿色还原电池进度风格。 */}
          <div className="ios-battery-slider-wrap" aria-label={t.batteryLevelLabel}>
            <RangeSlider
              value={pct}
              min={5}
              max={100}
              step={5}
              size="sm"
              color={greenHex}
              label=""
              showValue={false}
              onChange={(value) => onSetPowerEnv({ batteryPct: value })}
            />
          </div>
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
