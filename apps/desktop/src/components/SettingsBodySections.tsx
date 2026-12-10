import {
  areRenderOptionsEqual,
  getDefaultRenderOptions,
  type LightingPreset,
  type QualityTier,
  type RenderOptions,
  type SupersampleOption,
} from '@bbk-cappuccino/scene';
import { Action, StatusNotice, SettingSelect, Switch } from '@bbk-cappuccino/ui';
import { GpuSelectorSection } from '@/components/GpuSelectorSection';
import { KeymapEditorForm } from '@/components/KeymapEditorForm';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

type BooleanRenderKey = 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'agxOutput' | 'bloom';

export interface SettingsBodySectionsProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
  section: 'display' | 'input' | 'general';
}

/** 偏好设置弹窗内容：画质档位、棚拍灯光与反射底面、多 GPU、独立后处理、启动参数与键位定制 */
export function SettingsBodySections({ onRefreshGpuStatus, onRestartApp, section }: SettingsBodySectionsProps) {
  const locale = useAppStore((s) => s.locale);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const studioBackdrop = useAppStore((s) => s.studioBackdrop);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);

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
      <section className="glass-section">
        <SettingSelect
          label={t.language}
          value={locale}
          onChange={(value) => updatePrefs({ locale: value })}
          options={[
            { value: 'zh-CN', label: '简体中文' },
            { value: 'en-US', label: 'English' },
          ]}
        />
        <h3>{t.bootOptionsTitle}</h3>
        <Switch
          size="sm"
          labelSide="left"
          label={t.optSkipBootAnim}
          checked={bootOptions.skipBootAnim}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: checked } })}
        />
        <Switch
          size="sm"
          labelSide="left"
          label={t.optVirtualSim}
          checked={bootOptions.virtualSim}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: checked } })}
        />
        <Switch
          size="sm"
          labelSide="left"
          label={t.optEnableNet}
          checked={bootOptions.enableNet}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: checked } })}
        />
        <StatusNotice tone="info" title={t.aboutTitle}>
          {t.aboutBody}
        </StatusNotice>
      </section>
    );
  }

  return (
    <>
      <section className="glass-section">
        <h3>{t.sceneSettings}</h3>
        <SettingSelect<QualityTier>
          label={t.quality}
          value={quality}
          onChange={(q) => updatePrefs({ quality: q })}
          options={[
            { value: 'low', label: 'LOW' },
            { value: 'high', label: 'HIGH' },
            { value: 'ultra', label: 'ULTRA' },
            { value: 'classic2d', label: t.qualityClassic2d },
          ]}
        />
        <SettingSelect<LightingPreset>
          label={t.lighting}
          value={lightingPreset}
          onChange={(lp) => updatePrefs({ lightingPreset: lp })}
          options={[
            { value: 'studio', label: t.lightingStudio },
            { value: 'warm', label: t.lightingWarm },
          ]}
        />
        <Switch
          size="sm"
          labelSide="left"
          checked={studioBackdrop}
          label={t.studioBackdropLabel}
          onChange={(checked) => updatePrefs({ studioBackdrop: checked })}
        />
        <GpuSelectorSection onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />
      </section>

      <section className="glass-section">
        <div className="section-header-row">
          <h3>{t.renderOptionsTitle}</h3>
          <Action size="sm" disabled={!isCustomRender} onClick={() => updatePrefs({ renderOptions: presetDefaults })}>
            {t.renderResetPreset}
          </Action>
        </div>
        <SettingSelect<SupersampleOption>
          label={t.renderSupersample}
          value={renderOptions.supersample}
          onChange={(supersample) => updatePrefs({ renderOptions: { ...renderOptions, supersample } })}
          options={[
            { value: 'auto', label: t.renderSupersampleAuto },
            { value: '1x', label: '1×' },
            { value: '1.25x', label: '1.25×' },
            { value: '1.5x', label: '1.5×' },
          ]}
        />
        {renderToggleItems.map((item) => (
          <Switch
            key={item.key}
            size="sm"
            labelSide="left"
            label={item.label}
            description={item.desc}
            checked={renderOptions[item.key]}
            onChange={(checked) => toggleRenderFlag(item.key, checked)}
          />
        ))}
      </section>
    </>
  );
}
