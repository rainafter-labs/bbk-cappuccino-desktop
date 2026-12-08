import { I518_KEY_LABELS, I518_SEMANTIC_KEYS } from '@bbk-cappuccino/device-i518';
import type { LightingPreset, QualityTier } from '@bbk-cappuccino/scene';
import { Button, Modal, NoticeBanner, SegmentedControl } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

/** 桌面壳偏好设置、键位参考表与许可署名弹窗 */
export function SettingsModal() {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
  const quality = useAppStore((s) => s.quality);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const t = MESSAGES[locale];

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
