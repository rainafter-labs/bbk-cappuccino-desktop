import { Button, Modal } from '@bbk-cappuccino/ui';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';

export interface SettingsModalProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
}

/** 桌面壳偏好设置、多 GPU 选择、书桌时间与键位映射弹窗 */
export function SettingsModal({ onRefreshGpuStatus, onRestartApp }: SettingsModalProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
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
      <SettingsBodySections onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />
    </Modal>
  );
}
