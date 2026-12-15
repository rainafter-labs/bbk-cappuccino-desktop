import { useId } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassTabs,
} from '@bbk-cappuccino/ui';
import type { FirmwareProfileDto_Serialize } from '@/bindings';
import { DiagnosticsSettingsSection } from '@/components/DiagnosticsSettingsSection';
import { FirmwareSettingsSection } from '@/components/FirmwareSettingsSection';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import type { BootPreferencesState, SettingsTab } from '@/types';

export interface SettingsModalProps {
  isTauriEnv: boolean;
  benchmarkSpin: boolean;
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  onRefreshProfiles: () => Promise<FirmwareProfileDto_Serialize[]>;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
  onToggleSd: () => void;
  onPickSdDir: () => void;
  onClearSdDir: () => void;
  onRunBench: () => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootDefault: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

/** 桌面壳统一设置居中模态框（整合通用、显示、键位、固件、诊断五个页签） */
export function SettingsModal({
  isTauriEnv,
  benchmarkSpin,
  onRefreshGpuStatus,
  onRestartApp,
  onSetPowerEnv,
  onRefreshProfiles,
  onBootFirmware,
  onToggleSd,
  onPickSdDir,
  onClearSdDir,
  onRunBench,
  onConnectSidecar,
  onPing,
  onRestartSidecar,
  onStopSidecar,
  onBootDefault,
  onPickFirmwareAndBoot,
  onRunControl,
}: SettingsModalProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const section = useAppStore((s) => s.settingsTab);
  const locale = useAppStore((s) => s.locale);
  const complianceAccepted = useAppStore((s) => s.complianceAccepted);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);

  const headingId = useId();
  const t = MESSAGES[locale];
  // Why: 桌面端首次启动且尚未确认固件合规声明时，锁定「固件」页签不可直接忽略关闭（仍可点击「仅预览 3D」体验机模）。
  const closable = complianceAccepted || !isTauriEnv;

  return (
    <GlassDialog
      open={open}
      dismissible={closable}
      onOpenChange={(next) => {
        if (!next && closable) {
          setSettingsOpen(false);
        }
      }}
    >
      <GlassDialogContent
        inline
        className="w-[min(42rem,calc(100%-2rem))]!"
        initialFocus={() => document.getElementById(headingId)}
        finalFocus={() => document.getElementById('settings-control')}
      >
        <GlassDialogTitle id={headingId} tabIndex={-1} className="outline-none">
          {t.settingsTitle}
        </GlassDialogTitle>
        <GlassDialogDescription>{t.settingsSubtitle}</GlassDialogDescription>

        <div className="flex shrink-0 justify-center">
          <GlassTabs<SettingsTab>
            aria-label={t.settingsBtn}
            size="md"
            value={section}
            onValueChange={setSettingsTab}
            options={[
              { value: 'general', label: t.generalSettings },
              { value: 'display', label: t.displaySettings },
              { value: 'input', label: t.keymapTab },
              { value: 'firmware', label: t.firmwareTab },
              { value: 'diagnostics', label: t.expand },
            ]}
          />
        </div>

        <div className="lg-scroll-area flex flex-col gap-4">
          {section === 'firmware' ? (
            <FirmwareSettingsSection
              isTauriEnv={isTauriEnv}
              onRefreshProfiles={onRefreshProfiles}
              onBootFirmware={onBootFirmware}
              onToggleSd={onToggleSd}
              onPickSdDir={onPickSdDir}
              onClearSdDir={onClearSdDir}
            />
          ) : section === 'diagnostics' ? (
            <DiagnosticsSettingsSection
              isTauriEnv={isTauriEnv}
              benchmarkSpin={benchmarkSpin}
              onRunBench={onRunBench}
              onConnectSidecar={onConnectSidecar}
              onPing={onPing}
              onRestartSidecar={onRestartSidecar}
              onStopSidecar={onStopSidecar}
              onBootDefault={onBootDefault}
              onPickFirmwareAndBoot={onPickFirmwareAndBoot}
              onRunControl={onRunControl}
            />
          ) : (
            <SettingsBodySections
              section={section}
              onRefreshGpuStatus={onRefreshGpuStatus}
              onRestartApp={onRestartApp}
              onSetPowerEnv={onSetPowerEnv}
            />
          )}
        </div>

        {closable && (
          <GlassDialogFooter>
            <GlassDialogClose variant="solid">{t.done}</GlassDialogClose>
          </GlassDialogFooter>
        )}
      </GlassDialogContent>
    </GlassDialog>
  );
}
