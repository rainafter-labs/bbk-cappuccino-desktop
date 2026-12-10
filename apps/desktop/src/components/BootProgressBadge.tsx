import { StatusText, Action, StatusNotice } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

const ORDERED_MILESTONES = ['INT_Initialize', 'MMI_task', 'IdleTask', 'EntryIdleScreen'] as const;

export interface BootProgressBadgeProps {
  onRestartAfterCrash: () => void;
  onOpenWizard: () => void;
}

/** 视口左上角紧凑启动里程碑进度条及异常崩溃一键恢复横幅 */
export function BootProgressBadge({ onRestartAfterCrash, onOpenWizard }: BootProgressBadgeProps) {
  const locale = useAppStore((s) => s.locale);
  const phase = useEmulatorStore((s) => s.phase);
  const milestones = useEmulatorStore((s) => s.milestones);
  const crashDetail = useEmulatorStore((s) => s.crashDetail);
  const lastError = useEmulatorStore((s) => s.lastError);
  const loadError = useEmulatorStore((s) => s.loadError);
  const latestFrame = useEmulatorStore((s) => s.latestFrame);

  const t = MESSAGES[locale];
  const reachedIdle = milestones.includes('EntryIdleScreen') || Boolean(latestFrame);

  return (
    <div className="floating-status-stack">
      {loadError && (
        <StatusNotice tone="danger" title="3D Asset Error">
          {loadError}
        </StatusNotice>
      )}

      {phase === 'crashed' && (
        <StatusNotice
          tone="danger"
          title={t.crashTitle}
          actions={
            <>
              <Action emphasis="primary" size="sm" onClick={onRestartAfterCrash}>
                {t.crashRestart}
              </Action>
              <Action size="sm" onClick={onOpenWizard}>
                {t.firmwareBtn}
              </Action>
            </>
          }
        >
          <div className="mono-small">{crashDetail ?? lastError ?? 'Unexpected exit'}</div>
        </StatusNotice>
      )}

      {phase === 'error' && lastError && (
        <StatusNotice
          tone="warn"
          actions={
            <Action size="sm" onClick={onOpenWizard}>
              {t.firmwareBtn}
            </Action>
          }
        >
          {lastError}
        </StatusNotice>
      )}

      {(phase === 'connecting' || phase === 'booting' || (phase === 'running' && !reachedIdle)) && (
        <div className="milestone-pill">
          <StatusText tone="accent" dot>
            {phase === 'connecting' ? t.phaseConnecting : t.phaseBooting}
          </StatusText>
          <div className="milestone-steps">
            {ORDERED_MILESTONES.map((step) => {
              const hit = milestones.includes(step);
              return (
                <span key={step} className={`milestone-chip ${hit ? 'hit' : ''}`}>
                  {step}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
