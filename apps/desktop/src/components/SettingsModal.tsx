import { useState } from 'react';
import { GlassDialogClose, GlassTabs, SurfaceDialog } from '@bbk-cappuccino/ui';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

export interface SettingsModalProps {
  glassRendering: boolean;
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
}

/** 桌面壳偏好设置、多 GPU 选择、书桌时间与键位映射弹窗 */
export function SettingsModal({ glassRendering, onRefreshGpuStatus, onRestartApp }: SettingsModalProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const t = MESSAGES[locale];
  const [section, setSection] = useState<'display' | 'input' | 'general'>('display');

  return (
    <SurfaceDialog
      key={String(glassRendering)}
      open={open}
      title={t.settingsTitle}
      onClose={() => setSettingsOpen(false)}
      closeLabel={t.closeBtn}
      returnFocus={() => document.getElementById('settings-control')}
      footer={<GlassDialogClose className="glass-panel-done">{t.done}</GlassDialogClose>}
    >
      <GlassTabs
        aria-label={t.settingsBtn}
        size="sm"
        value={section}
        onValueChange={setSection}
        className="glass-panel-tabs"
        options={[
          { value: 'display', label: t.displaySettings },
          { value: 'input', label: t.keymapTitle },
          { value: 'general', label: t.generalSettings },
        ]}
      />
      <SettingsBodySections section={section} onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />
    </SurfaceDialog>
  );
}
