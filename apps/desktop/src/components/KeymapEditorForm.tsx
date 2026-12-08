import { useEffect, useState } from 'react';
import {
  buildPrimaryKeyBindings,
  detectKeymapConflicts,
  formatPhysicalKeyLabel,
  I518_KEYMAP_PRESETS,
  I518_KEY_LABELS,
  I518_SEMANTIC_KEYS,
  type I518SemanticKey,
  type KeymapPresetId,
  resolveKeymap,
} from '@bbk-cappuccino/device-i518';
import { Button, NoticeBanner, SegmentedControl } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

/**
 * 交互式键位编辑器：支持预设方案切换、单键录制覆盖、物理冲突检测告警与自定义复位。
 * // Why: 用户点击“重绑”进入录制态时，临时屏蔽模拟器转发并拦截下一物理键（Esc 取消）写入 `customKeymap`。
 */
export function KeymapEditorForm() {
  const locale = useAppStore((s) => s.locale);
  const keymapPreset = useAppStore((s) => s.keymapPreset);
  const customKeymap = useAppStore((s) => s.customKeymap);
  const updatePrefs = useAppStore((s) => s.updatePrefs);

  const [recordingKey, setRecordingKey] = useState<I518SemanticKey | null>(null);

  const t = MESSAGES[locale];
  const effectiveMap = resolveKeymap(keymapPreset, customKeymap);
  const bindingsBySemantic = buildPrimaryKeyBindings(effectiveMap);
  const conflictReport = detectKeymapConflicts(effectiveMap, customKeymap);
  const conflictCodes = new Set(conflictReport.duplicateCodes.map((c) => c.code));

  useEffect(() => {
    if (!recordingKey) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.code === 'Escape') {
        setRecordingKey(null);
        return;
      }
      if (!ev.code || ev.code === 'Tab' || ev.code === 'AltLeft' || ev.code === 'AltRight') {
        return;
      }
      const nextCustom: Record<string, string> = { ...customKeymap, [ev.code]: recordingKey };
      updatePrefs({ customKeymap: nextCustom }, true);
      setRecordingKey(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [recordingKey, customKeymap, updatePrefs]);

  const hasCustomOverrides = Object.keys(customKeymap).length > 0;

  return (
    <section className="wizard-section">
      <div className="section-header-row">
        <h3>{t.keymapTitle}</h3>
        <Button
          size="sm"
          variant="ghost"
          disabled={!hasCustomOverrides && keymapPreset === 'default'}
          onClick={() => updatePrefs({ keymapPreset: 'default', customKeymap: {} }, true)}
        >
          {t.keymapResetCustom}
        </Button>
      </div>

      <div className="settings-row">
        <span>{t.keymapPresetLabel}</span>
        <SegmentedControl<Exclude<KeymapPresetId, 'custom'>>
          size="sm"
          value={keymapPreset === 'numpad' || keymapPreset === 'wasd' ? keymapPreset : 'default'}
          onChange={(p) => updatePrefs({ keymapPreset: p }, true)}
          options={I518_KEYMAP_PRESETS.map((p) => ({
            value: p.id,
            label: locale === 'zh-CN' ? p.labelZh : p.labelEn,
          }))}
        />
      </div>

      {conflictReport.duplicateCodes.length > 0 && (
        <NoticeBanner tone="warn">
          {t.keymapConflictWarn}{' '}
          {conflictReport.duplicateCodes
            .map((c) => `${formatPhysicalKeyLabel(c.code)} (${c.keys.join('/')})`)
            .join(' · ')}
        </NoticeBanner>
      )}

      {recordingKey && (
        <NoticeBanner tone="info">
          [{locale === 'zh-CN' ? I518_KEY_LABELS[recordingKey].zh : I518_KEY_LABELS[recordingKey].en}]{' '}
          {t.keymapRecordPrompt}
        </NoticeBanner>
      )}

      <div className="keymap-table">
        {I518_SEMANTIC_KEYS.map((semantic) => {
          const info = I518_KEY_LABELS[semantic];
          const codes = bindingsBySemantic[semantic] ?? [];
          const hasConflict = codes.some((c) => conflictCodes.has(c));
          const isRecording = recordingKey === semantic;
          return (
            <button
              key={semantic}
              type="button"
              className={`keymap-item keymap-item--interactive ${isRecording ? 'recording' : ''} ${hasConflict ? 'conflict' : ''}`}
              onClick={() => setRecordingKey(isRecording ? null : semantic)}
            >
              <span>{locale === 'zh-CN' ? info.zh : info.en}</span>
              <code>
                {isRecording
                  ? '…'
                  : codes.length > 0
                    ? codes.slice(0, 2).map(formatPhysicalKeyLabel).join(' / ')
                    : t.keymapClickToBind}
              </code>
            </button>
          );
        })}
      </div>

      <small className="muted-subtitle">{t.keymapGamepadHint}</small>
    </section>
  );
}
