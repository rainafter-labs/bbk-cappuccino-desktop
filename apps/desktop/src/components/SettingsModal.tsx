import { I518_KEY_LABELS, I518_SEMANTIC_KEYS } from '@bbk-cappuccino/device-i518';
import {
  areRenderOptionsEqual,
  getDefaultRenderOptions,
  type LightingPreset,
  type QualityTier,
  type RenderOptions,
  type SupersampleOption,
} from '@bbk-cappuccino/scene';
import { Button, Modal, NoticeBanner, SegmentedControl } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

type BooleanRenderKey = 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'agxOutput' | 'bloom';

/** 桌面壳偏好设置、独立后处理开关、键位参考表与许可署名弹窗 */
export function SettingsModal() {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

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
    <Modal
      open={open}
      title={t.settingsTitle}
      subtitle={t.settingsSubtitle}
      onClose={() => setSettingsOpen(false)}
      closeLabel={t.closeBtn}
      footer={
        <Button variant="primary" onClick={() => setSettingsOpen(false)}>
          {t.closeBtn}
        </Button>
      }
    >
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

      <section className="wizard-section">
        <h3>{t.keymapTitle}</h3>
        <div className="keymap-table">
          {I518_SEMANTIC_KEYS.map((key) => {
            const info = I518_KEY_LABELS[key];
            return (
              <div key={key} className="keymap-item">
                <span>{locale === 'zh-CN' ? info.zh : info.en}</span>
                <code>{info.hint}</code>
              </div>
            );
          })}
        </div>
      </section>

      <NoticeBanner tone="info" title={t.aboutTitle}>
        {t.aboutBody}
      </NoticeBanner>
    </Modal>
  );
}
