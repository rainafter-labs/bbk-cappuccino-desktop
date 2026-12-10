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
import { PanelButton, PanelSelect, StatusNotice } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

/**
 * 交互式键位编辑器：支持预设切换、点击录制、冲突检测与恢复默认。
 * // Why: 录制态临时拦截下一次物理按键（Esc 取消）写入 customKeymap，避免转发给模拟器。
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
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.keymapTitle}</h3>
        <PanelButton
          size="xs"
          disabled={!hasCustomOverrides && keymapPreset === 'default'}
          onClick={() => updatePrefs({ keymapPreset: 'default', customKeymap: {} }, true)}
        >
          {t.keymapResetCustom}
        </PanelButton>
      </div>

      <div className="lg-group-list">
        <PanelSelect
          label={t.keymapPresetLabel}
          value={keymapPreset === 'numpad' || keymapPreset === 'wasd' ? keymapPreset : 'default'}
          onValueChange={(next) => {
            if (next === 'default' || next === 'numpad' || next === 'wasd') {
              updatePrefs({ keymapPreset: next as Exclude<KeymapPresetId, 'custom'> }, true);
            }
          }}
          options={I518_KEYMAP_PRESETS.map((p) => ({
            value: p.id,
            label: locale === 'zh-CN' ? p.labelZh : p.labelEn,
          }))}
        />
      </div>

      {conflictReport.duplicateCodes.length > 0 && (
        <StatusNotice tone="warn">
          {t.keymapConflictWarn}{' '}
          {conflictReport.duplicateCodes
            .map((c) => `${formatPhysicalKeyLabel(c.code)} (${c.keys.join('/')})`)
            .join(' · ')}
        </StatusNotice>
      )}

      {recordingKey && (
        <StatusNotice tone="info">
          {locale === 'zh-CN' ? I518_KEY_LABELS[recordingKey].zh : I518_KEY_LABELS[recordingKey].en}：
          {t.keymapRecordPrompt}
        </StatusNotice>
      )}

      <div className="keymap-grid">
        {I518_SEMANTIC_KEYS.map((semantic) => {
          const info = I518_KEY_LABELS[semantic];
          const codes = bindingsBySemantic[semantic] ?? [];
          const hasConflict = codes.some((c) => conflictCodes.has(c));
          const isRecording = recordingKey === semantic;
          return (
            <button
              key={semantic}
              type="button"
              className={`keymap-cell ${isRecording ? 'is-recording' : ''} ${hasConflict ? 'is-conflict' : ''}`}
              onClick={() => setRecordingKey(isRecording ? null : semantic)}
            >
              <span className="keymap-cell-name">{locale === 'zh-CN' ? info.zh : info.en}</span>
              <kbd className="keymap-cell-kbd">
                {isRecording
                  ? '…'
                  : codes.length > 0
                    ? codes.slice(0, 2).map(formatPhysicalKeyLabel).join(' / ')
                    : t.keymapClickToBind}
              </kbd>
            </button>
          );
        })}
      </div>

      <small className="muted-subtitle">{t.keymapGamepadHint}</small>
    </section>
  );
}
