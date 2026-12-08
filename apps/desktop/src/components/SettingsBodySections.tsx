import {
  areRenderOptionsEqual,
  getDefaultRenderOptions,
  type LightingPreset,
  type QualityTier,
  type RenderOptions,
  type SupersampleOption,
  TIME_OF_DAY_PRESETS,
} from '@bbk-cappuccino/scene';
import { Button, NoticeBanner, SegmentedControl } from '@bbk-cappuccino/ui';
import { GpuSelectorSection } from '@/components/GpuSelectorSection';
import { KeymapEditorForm } from '@/components/KeymapEditorForm';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

type BooleanRenderKey = 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'agxOutput' | 'bloom';

export interface SettingsBodySectionsProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
  includeKeymap?: boolean;
  includeAbout?: boolean;
}

/** 可在独立设置弹窗与 FLIP 2D 展平表单中复用的完整偏好设置、多 GPU 与时段控制区域 */
export function SettingsBodySections({
  onRefreshGpuStatus,
  onRestartApp,
  includeKeymap = true,
  includeAbout = true,
}: SettingsBodySectionsProps) {
  const locale = useAppStore((s) => s.locale);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const sceneTimeHours = useAppStore((s) => s.sceneTimeHours);
  const followSystemClock = useAppStore((s) => s.followSystemClock);
  const lampEnabled = useAppStore((s) => s.lampEnabled);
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

  return (
    <>
      <div className="settings-grid">
        <div className="settings-row">
          <span>{t.quality}</span>
          <SegmentedControl<QualityTier>
            value={quality}
            onChange={(q) => updatePrefs({ quality: q })}
            options={[
              { value: 'low', label: 'LOW' },
              { value: 'high', label: 'HIGH' },
              { value: 'ultra', label: 'ULTRA' },
              { value: 'classic2d', label: t.qualityClassic2d },
            ]}
          />
        </div>

        <div className="settings-row">
          <span>{t.lighting}</span>
          <SegmentedControl<LightingPreset>
            value={lightingPreset}
            onChange={(lp) => updatePrefs({ lightingPreset: lp })}
            options={[
              { value: 'studio', label: t.lightingStudio },
              { value: 'warm', label: t.lightingWarm },
            ]}
          />
        </div>
      </div>

      <section className="wizard-section">
        <div className="section-header-row">
          <h3>{t.sceneTimeTitle}</h3>
          <Button size="sm" active={lampEnabled} onClick={() => updatePrefs({ lampEnabled: !lampEnabled })}>
            {lampEnabled ? t.lampOn : t.lampOff}
          </Button>
        </div>
        <div className="row">
          {(
            [
              ['morning', t.timeMorning],
              ['afternoon', t.timeAfternoon],
              ['dusk', t.timeDusk],
              ['night', t.timeNight],
            ] as const
          ).map(([presetKey, label]) => (
            <Button
              key={presetKey}
              size="sm"
              active={!followSystemClock && Math.abs(sceneTimeHours - TIME_OF_DAY_PRESETS[presetKey]) < 0.35}
              onClick={() => updatePrefs({ sceneTimeHours: TIME_OF_DAY_PRESETS[presetKey], followSystemClock: false })}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="settings-row">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={followSystemClock}
              onChange={(ev) => updatePrefs({ followSystemClock: ev.target.checked })}
            />
            <span>{t.followSystemClock}</span>
          </label>
          <input
            type="range"
            min={0}
            max={23.9}
            step={0.1}
            disabled={followSystemClock}
            value={sceneTimeHours}
            onChange={(ev) => updatePrefs({ sceneTimeHours: Number(ev.target.value), followSystemClock: false })}
          />
        </div>
      </section>

      <GpuSelectorSection onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />

      <section className="wizard-section">
        <div className="section-header-row">
          <h3>{t.renderOptionsTitle}</h3>
          <Button
            size="sm"
            variant="ghost"
            disabled={!isCustomRender}
            onClick={() => updatePrefs({ renderOptions: presetDefaults })}
          >
            {t.renderResetPreset}
          </Button>
        </div>

        <div className="settings-row">
          <span>{t.renderSupersample}</span>
          <SegmentedControl<SupersampleOption>
            size="sm"
            value={renderOptions.supersample}
            onChange={(supersample) => updatePrefs({ renderOptions: { ...renderOptions, supersample } })}
            options={[
              { value: 'auto', label: t.renderSupersampleAuto },
              { value: '1x', label: '1×' },
              { value: '1.25x', label: '1.25×' },
              { value: '1.5x', label: '1.5×' },
            ]}
          />
        </div>

        {renderToggleItems.map((item) => (
          <label key={item.key} className="checkbox-row checkbox-row--rich">
            <input
              type="checkbox"
              checked={renderOptions[item.key]}
              onChange={(ev) => toggleRenderFlag(item.key, ev.target.checked)}
            />
            <span className="checkbox-copy">
              <span>{item.label}</span>
              <small>{item.desc}</small>
            </span>
          </label>
        ))}
      </section>

      <section className="wizard-section">
        <h3>{t.bootOptionsTitle}</h3>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={bootOptions.skipBootAnim}
            onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: ev.target.checked } })}
          />
          <span>{t.optSkipBootAnim}</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={bootOptions.virtualSim}
            onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: ev.target.checked } })}
          />
          <span>{t.optVirtualSim}</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={bootOptions.enableNet}
            onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: ev.target.checked } })}
          />
          <span>{t.optEnableNet}</span>
        </label>
      </section>

      {includeKeymap && <KeymapEditorForm />}

      {includeAbout && (
        <NoticeBanner tone="info" title={t.aboutTitle}>
          {t.aboutBody}
        </NoticeBanner>
      )}
    </>
  );
}
