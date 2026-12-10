import { useId, useState } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassTabs,
} from '@bbk-cappuccino/ui';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

export interface SettingsModalProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
}

/** 桌面壳偏好设置居中模态框 */
export function SettingsModal({ onRefreshGpuStatus, onRestartApp }: SettingsModalProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const headingId = useId();
  const t = MESSAGES[locale];
  const [section, setSection] = useState<'display' | 'input' | 'general'>('display');

  return (
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setSection('display');
          setSettingsOpen(false);
        }
      }}
    >
      <GlassDialogContent
        inline
        className="w-[min(38rem,calc(100%-2rem))]!"
        initialFocus={() => document.getElementById(headingId)}
        finalFocus={() => document.getElementById('settings-control')}
      >
        <GlassDialogTitle id={headingId} tabIndex={-1} className="outline-none">
          {t.settingsTitle}
        </GlassDialogTitle>
        <GlassDialogDescription>{t.settingsSubtitle}</GlassDialogDescription>

        <div className="flex shrink-0 justify-center">
          <GlassTabs
            aria-label={t.settingsBtn}
            size="md"
            value={section}
            onValueChange={setSection}
            options={[
              { value: 'display', label: t.displaySettings },
              { value: 'input', label: t.keymapTab },
              { value: 'general', label: t.generalSettings },
            ]}
          />
        </div>

        <div className="lg-scroll-area flex flex-col gap-4">
          <SettingsBodySections section={section} onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />
        </div>

        <GlassDialogFooter>
          <GlassDialogClose variant="solid">{t.done}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
