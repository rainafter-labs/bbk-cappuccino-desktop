import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { Form2DSection } from '@bbk-cappuccino/scene';
import { Badge, Button, SegmentedControl } from '@bbk-cappuccino/ui';
import { KeymapEditorForm } from '@/components/KeymapEditorForm';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface FlipFormOverlayProps {
  onRefreshGpuStatus: () => Promise<unknown>;
  onRestartApp: () => Promise<void>;
}

/**
 * 3D 磨砂亚克力立牌 ↔ 2D 清晰 DOM 表单面板 FLIP 交接容器（约 180 ms 展开/折叠）。
 * // Why: 当需要输入中文/复杂表单编辑或查看完整多 GPU/键位冲突表时，平滑投影并展平为原生 DOM 表单，绕开 WebGL IME 与小字清晰度局限。
 */
export function FlipFormOverlay({ onRefreshGpuStatus, onRestartApp }: FlipFormOverlayProps) {
  const sceneMode = useAppStore((s) => s.sceneMode);
  const activeFormSection = useAppStore((s) => s.activeFormSection);
  const flipSourceRect = useAppStore((s) => s.flipSourceRect);
  const locale = useAppStore((s) => s.locale);
  const openForm2D = useAppStore((s) => s.openForm2D);
  const closeForm2D = useAppStore((s) => s.closeForm2D);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setDiagnosticsOpen = useAppStore((s) => s.setDiagnosticsOpen);

  const phase = useEmulatorStore((s) => s.phase);
  const statsText = useEmulatorStore((s) => s.statsText);
  const logs = useEmulatorStore((s) => s.logs);
  const profiles = useEmulatorStore((s) => s.firmwareProfiles);
  const activeFirmwareId = useAppStore((s) => s.activeFirmwareId);

  const cardRef = useRef<HTMLDivElement>(null);
  const open = sceneMode === 'form2d';
  const t = MESSAGES[locale];

  // 入场 FLIP First->Invert->Play 动画
  useLayoutEffect(() => {
    if (!open || !cardRef.current || typeof cardRef.current.animate !== 'function') return;
    const card = cardRef.current;
    const dst = card.getBoundingClientRect();
    const src = flipSourceRect;

    if (!src || dst.width < 10 || dst.height < 10) {
      card.animate(
        [
          { opacity: 0, transform: 'scale(0.94) translateY(10px)' },
          { opacity: 1, transform: 'scale(1) translateY(0)' },
        ],
        { duration: 175, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
      );
      return;
    }

    const dx = src.left + src.width / 2 - (dst.left + dst.width / 2);
    const dy = src.top + src.height / 2 - (dst.top + dst.height / 2);
    const sx = Math.max(0.22, Math.min(1.1, src.width / dst.width));
    const sy = Math.max(0.22, Math.min(1.1, src.height / dst.height));
    card.animate(
      [
        { opacity: 0.45, transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
        { opacity: 1, transform: 'translate(0px, 0px) scale(1, 1)' },
      ],
      { duration: 185, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
    );
  }, [open, flipSourceRect]);

  const handleFoldClose = useCallback(() => {
    const card = cardRef.current;
    const src = flipSourceRect;
    if (!card || typeof card.animate !== 'function' || !src) {
      closeForm2D();
      return;
    }
    const dst = card.getBoundingClientRect();
    const dx = src.left + src.width / 2 - (dst.left + dst.width / 2);
    const dy = src.top + src.height / 2 - (dst.top + dst.height / 2);
    const sx = Math.max(0.22, Math.min(1.1, src.width / Math.max(1, dst.width)));
    const sy = Math.max(0.22, Math.min(1.1, src.height / Math.max(1, dst.height)));

    const anim = card.animate(
      [
        { opacity: 1, transform: 'translate(0px, 0px) scale(1, 1)' },
        { opacity: 0.25, transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      ],
      { duration: 165, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => closeForm2D();
  }, [flipSourceRect, closeForm2D]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        handleFoldClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleFoldClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="flip-backdrop" role="dialog" aria-modal="true" onClick={handleFoldClose}>
      <div ref={cardRef} className="flip-card" onClick={(ev) => ev.stopPropagation()}>
        <header className="flip-header">
          <div className="flip-title-group">
            <h2>{t.form2dTitle}</h2>
            <SegmentedControl<Form2DSection>
              size="sm"
              value={activeFormSection}
              onChange={(s) => openForm2D(s)}
              options={[
                { value: 'keymap', label: t.formSectionKeymap },
                { value: 'settings', label: t.formSectionSettings },
                { value: 'firmware', label: t.formSectionFirmware },
                { value: 'diagnostics', label: t.formSectionDiag },
              ]}
            />
          </div>
          <Button size="sm" variant="primary" onClick={handleFoldClose}>
            {t.form2dBackToPanel}
          </Button>
        </header>

        <div className="flip-body">
          {activeFormSection === 'keymap' && <KeymapEditorForm />}

          {activeFormSection === 'settings' && (
            <SettingsBodySections
              onRefreshGpuStatus={onRefreshGpuStatus}
              onRestartApp={onRestartApp}
              includeKeymap={false}
              includeAbout={false}
            />
          )}

          {activeFormSection === 'firmware' && (
            <section className="wizard-section">
              <div className="section-header-row">
                <h3>{t.savedProfilesTitle}</h3>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    closeForm2D();
                    setWizardOpen(true);
                  }}
                >
                  {t.wizardTitle}
                </Button>
              </div>
              {profiles.map((p) => (
                <div key={p.id} className={`profile-row ${p.id === activeFirmwareId ? 'selected' : ''}`}>
                  <span>{p.label}</span>
                  <Badge tone={p.validOnDisk ? 'ok' : 'danger'}>
                    {p.validOnDisk ? p.symbolsCount : t.missingOnDisk}
                  </Badge>
                </div>
              ))}
            </section>
          )}

          {activeFormSection === 'diagnostics' && (
            <section className="wizard-section">
              <div className="section-header-row">
                <h3>{t.diagnosticsBtn}</h3>
                <Button
                  size="sm"
                  onClick={() => {
                    closeForm2D();
                    setDiagnosticsOpen(true);
                  }}
                >
                  {t.expand}
                </Button>
              </div>
              <div className="mono-small">
                Phase: {phase} · {statsText}
              </div>
              <div className="log-box">
                {logs.length === 0 ? 'Logs...' : logs.slice(0, 12).map((l, idx) => <div key={`${idx}-${l}`}>{l}</div>)}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
