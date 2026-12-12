import {
  areRenderOptionsEqual,
  getDefaultRenderOptions,
  type LightingPreset,
  type QualityTier,
  type RenderOptions,
  type SupersampleOption,
} from '@bbk-cappuccino/scene';
import { PanelButton, PanelSelect, PanelSwitch, RangeSlider, StatusNotice, StatusText } from '@bbk-cappuccino/ui';
import { GpuSelectorSection } from '@/components/GpuSelectorSection';
import { KeymapEditorForm } from '@/components/KeymapEditorForm';
import { MESSAGES, type Locale } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

type BooleanRenderKey = 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'agxOutput' | 'bloom';

export interface SettingsBodySectionsProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  section: 'general' | 'display' | 'input';
}

/** 偏好设置弹窗内容（通用、显示、键位页签，面板内部统一使用无穿透轻量控件） */
export function SettingsBodySections({
  onRefreshGpuStatus,
  onRestartApp,
  onSetPowerEnv,
  section,
}: SettingsBodySectionsProps) {
  const locale = useAppStore((s) => s.locale);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const studioBackdrop = useAppStore((s) => s.studioBackdrop);
  const showHudHint = useAppStore((s) => s.showHudHint);
  const powerEnv = useAppStore((s) => s.powerEnv);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const cameraActive = useEmulatorStore((s) => s.cameraActive);

  const t = MESSAGES[locale];
  const presetDefaults = getDefaultRenderOptions(quality);
  const isCustomRender = !areRenderOptionsEqual(renderOptions, presetDefaults);

  const renderToggleItems: ReadonlyArray<{ key: BooleanRenderKey; label: string; desc: string }> = [
    { key: 'hdrOffscreen', label: t.renderHdrOffscreen, desc: t.renderHdrOffscreenDesc },
    { key: 'msaa', label: t.renderMsaa, desc: t.renderMsaaDesc },
    { key: 'gtao', label: t.renderGtao, desc: t.renderGtaoDesc },
    { key: 'smaa', label: t.renderSmaa, desc: t.renderSmaaDesc },
    { key: 'agxOutput', label: t.renderAgxOutput, desc: t.renderAgxOutputDesc },
    { key: 'bloom', label: t.renderBloom, desc: t.renderBloomDesc },
  ];

  const toggleRenderFlag = (key: BooleanRenderKey, checked: boolean) => {
    const next: RenderOptions = {
      ...renderOptions,
      [key]: checked,
    };
    updatePrefs({ renderOptions: next });
  };

  if (section === 'input') return <KeymapEditorForm />;

  if (section === 'general') {
    return (
      <>
        <section className="lg-group">
          <div className="lg-group-header">
            <h3 className="lg-group-title">{t.generalSettings}</h3>
          </div>
          <div className="lg-group-list">
            <PanelSelect
              label={t.language}
              value={locale}
              onValueChange={(next) => {
                if (next === 'zh-CN' || next === 'en-US') updatePrefs({ locale: next as Locale });
              }}
              options={[
                { value: 'zh-CN', label: '简体中文' },
                { value: 'en-US', label: 'English' },
              ]}
            />
            <PanelSwitch
              label={t.showHudHintLabel}
              description={t.showHudHintDesc}
              checked={showHudHint}
              onChange={(checked) => updatePrefs({ showHudHint: checked })}
            />
          </div>
        </section>

        <section className="lg-group">
          <div className="lg-group-header">
            <h3 className="lg-group-title">{t.peripheralsBtn}</h3>
            <StatusText tone={cameraActive ? 'ok' : 'neutral'} dot>
              {cameraActive ? t.cameraActiveLabel : t.cameraStandbyLabel}
            </StatusText>
          </div>
          <div className="lg-group-list">
            <PanelSwitch
              label={t.headsetLabel}
              checked={powerEnv.headset}
              description={powerEnv.headset ? t.headsetOnDesc : t.headsetOffDesc}
              onChange={(headset) => onSetPowerEnv({ headset })}
            />
            <PanelSwitch
              label={t.chargerLabel}
              checked={powerEnv.charger}
              description={powerEnv.charger ? t.chargerOnDesc : t.chargerOffDesc}
              onChange={(charger) => onSetPowerEnv({ charger })}
            />
            <RangeSlider
              size="sm"
              label={t.batteryLevelLabel}
              value={powerEnv.batteryPct}
              min={5}
              max={100}
              step={5}
              onChange={(value) => onSetPowerEnv({ batteryPct: value })}
            />
          </div>
        </section>

        <StatusNotice tone="info" title={t.aboutTitle}>
          {t.aboutBody}
        </StatusNotice>
      </>
    );
  }

  return (
    <>
      <section className="lg-group">
        <div className="lg-group-header">
          <h3 className="lg-group-title">{t.sceneSettings}</h3>
        </div>
        <div className="lg-group-list">
          <PanelSelect
            label={t.quality}
            value={quality}
            onValueChange={(next) => {
              if (next === 'low' || next === 'high' || next === 'ultra') updatePrefs({ quality: next as QualityTier });
            }}
            options={[
              { value: 'low', label: t.qualityLow },
              { value: 'high', label: t.qualityHigh },
              { value: 'ultra', label: t.qualityUltra },
            ]}
          />
          <PanelSelect
            label={t.lighting}
            value={lightingPreset}
            onValueChange={(next) => {
              if (next === 'studio' || next === 'warm') updatePrefs({ lightingPreset: next as LightingPreset });
            }}
            options={[
              { value: 'studio', label: t.lightingStudio },
              { value: 'warm', label: t.lightingWarm },
            ]}
          />
          <PanelSwitch
            checked={studioBackdrop}
            label={t.studioBackdropLabel}
            onChange={(checked) => updatePrefs({ studioBackdrop: checked })}
          />
        </div>
      </section>

      <GpuSelectorSection onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />

      <section className="lg-group">
        <div className="lg-group-header">
          <h3 className="lg-group-title">{t.renderOptionsTitle}</h3>
          <PanelButton
            size="xs"
            disabled={!isCustomRender}
            onClick={() => updatePrefs({ renderOptions: presetDefaults })}
          >
            {t.renderResetPreset}
          </PanelButton>
        </div>
        <div className="lg-group-list">
          <PanelSelect
            label={t.renderSupersample}
            value={renderOptions.supersample}
            onValueChange={(next) => {
              if (next === 'auto' || next === '1x' || next === '1.25x' || next === '1.5x') {
                updatePrefs({ renderOptions: { ...renderOptions, supersample: next as SupersampleOption } });
              }
            }}
            options={[
              { value: 'auto', label: t.renderSupersampleAuto },
              { value: '1x', label: '1×' },
              { value: '1.25x', label: '1.25×' },
              { value: '1.5x', label: '1.5×' },
            ]}
          />
          {renderToggleItems.map((item) => (
            <PanelSwitch
              key={item.key}
              label={item.label}
              description={item.desc}
              checked={renderOptions[item.key]}
              onChange={(checked) => toggleRenderFlag(item.key, checked)}
            />
          ))}
        </div>
      </section>
    </>
  );
}
