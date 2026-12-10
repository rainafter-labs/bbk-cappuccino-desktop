import { useEffect, useId, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  Checkbox,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  PanelButton,
  PanelSwitch,
  StatusNotice,
  StatusText,
} from '@bbk-cappuccino/ui';
import { type FirmwareProbeResultDto_Serialize, type FirmwareProfileDto_Serialize, commands } from '@/bindings';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState } from '@/types';

const MILESTONE_KEYS = ['INT_Initialize', 'MMI_task', 'IdleTask', 'EntryIdleScreen'] as const;

export interface FirmwareWizardModalProps {
  isTauriEnv: boolean;
  onRefreshProfiles: () => Promise<FirmwareProfileDto_Serialize[]>;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
}

/** 简约化的固件导入与启动设置弹窗 */
export function FirmwareWizardModal({ isTauriEnv, onRefreshProfiles, onBootFirmware }: FirmwareWizardModalProps) {
  const open = useAppStore((s) => s.wizardOpen);
  const locale = useAppStore((s) => s.locale);
  const hydrated = useAppStore((s) => s.hydrated);
  const complianceAccepted = useAppStore((s) => s.complianceAccepted);
  const activeFirmwareId = useAppStore((s) => s.activeFirmwareId);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);

  const profiles = useEmulatorStore((s) => s.firmwareProfiles);
  const localDefaultDir = useEmulatorStore((s) => s.localDefaultFirmwareDir);
  const setTransportMode = useEmulatorStore((s) => s.setTransportMode);

  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showProbeDetail, setShowProbeDetail] = useState(false);
  const [probeRecord, setProbeRecord] = useState<{ dir: string; result: FirmwareProbeResultDto_Serialize } | null>(
    null,
  );

  const t = MESSAGES[locale];
  const selectedProfile = profiles.find((p) => p.id === activeFirmwareId) ?? profiles[0] ?? null;
  const targetFirmwareDir = open && isTauriEnv && selectedProfile?.validOnDisk ? selectedProfile.firmwareDir : null;
  const probeSummary = probeRecord && probeRecord.dir === targetFirmwareDir ? probeRecord.result : null;

  useEffect(() => {
    if (!targetFirmwareDir) return;
    let cancelled = false;
    void commands
      .firmwareProbe(targetFirmwareDir)
      .then((res) => {
        if (!cancelled) setProbeRecord({ dir: targetFirmwareDir, result: res });
      })
      .catch(() => {
        if (!cancelled) setProbeRecord(null);
      });
    return () => {
      cancelled = true;
    };
  }, [targetFirmwareDir]);

  const handleImportResult = async (profile: FirmwareProfileDto_Serialize) => {
    await onRefreshProfiles();
    updatePrefs({ activeFirmwareId: profile.id }, true);
    const probe = await commands.firmwareProbe(profile.firmwareDir);
    setProbeRecord({ dir: profile.firmwareDir, result: probe });
    setErrorMsg(null);
  };

  const handleImport = async (kind: 'directory' | 'archive', explicitDir?: string) => {
    if (!isTauriEnv || !hydrated || !complianceAccepted || busy) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const path =
        explicitDir ??
        (await openDialog({
          directory: kind === 'directory',
          multiple: false,
          filters: kind === 'archive' ? [{ name: 'Firmware Archive', extensions: ['zip', 'rar'] }] : undefined,
        }));
      if (typeof path !== 'string' || !path) return;
      const profile =
        kind === 'directory'
          ? await commands.firmwareImportDir(path, explicitDir ? 'Local Default' : null)
          : await commands.firmwareImportZip(path, null);
      await handleImportResult(profile);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (id: string) => {
    if (!isTauriEnv) return;
    setBusy(true);
    try {
      await commands.firmwareRemove(id);
      const nextList = await onRefreshProfiles();
      if (activeFirmwareId === id) {
        updatePrefs({ activeFirmwareId: nextList[0]?.id ?? null }, true);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePickSd = async () => {
    if (!isTauriEnv) return;
    const sdPath = await openDialog({
      directory: false,
      multiple: false,
      filters: [{ name: 'SD Disk Image', extensions: ['img', 'bin'] }],
    });
    if (typeof sdPath === 'string' && sdPath) {
      updatePrefs({ bootOptions: { ...bootOptions, sdImg: sdPath } });
    }
  };

  const handleSaveAndBoot = async () => {
    if (!complianceAccepted || !selectedProfile || !selectedProfile.validOnDisk) return;
    updatePrefs(
      {
        complianceAccepted: true,
        activeFirmwareId: selectedProfile.id,
        bootOptions,
      },
      true,
    );
    setTransportMode('tauri');
    setWizardOpen(false);
    await onBootFirmware(selectedProfile.firmwareDir, bootOptions);
  };

  const handleTryMock = () => {
    setTransportMode('mock');
    setWizardOpen(false);
  };

  const closable = !busy && (complianceAccepted || !isTauriEnv);
  const importDisabled = !hydrated || !complianceAccepted || busy;
  const totalMiB = probeSummary
    ? (
        (probeSummary.rom.bytes + probeSummary.secondaryRom.bytes + probeSummary.demandPagingRom0.bytes) /
        1024 /
        1024
      ).toFixed(1)
    : null;
  const sdFileName = bootOptions.sdImg ? (bootOptions.sdImg.split(/[/\\]/).pop() ?? bootOptions.sdImg) : null;

  return (
    <GlassDialog
      open={open}
      dismissible={closable}
      onOpenChange={(next) => {
        if (!next && closable) setWizardOpen(false);
      }}
    >
      <GlassDialogContent
        inline
        className="w-[min(38rem,calc(100%-2rem))]!"
        initialFocus={() => document.getElementById(headingId)}
        finalFocus={() => document.getElementById('more-control')}
      >
        <GlassDialogTitle id={headingId} tabIndex={-1} className="outline-none">
          {t.wizardTitle}
        </GlassDialogTitle>
        <GlassDialogDescription>{t.wizardSubtitle}</GlassDialogDescription>

        <div className="lg-scroll-area flex flex-col gap-4">
          <div className="lg-group-list gap-2.5!">
            <small className="muted-subtitle">{t.complianceBody}</small>
            <Checkbox
              size="sm"
              disabled={!hydrated || busy}
              checked={complianceAccepted}
              onChange={(checked) => updatePrefs({ complianceAccepted: checked })}
              label={t.complianceCheck}
            />
          </div>

          {errorMsg && <StatusNotice tone="danger">{errorMsg}</StatusNotice>}
          {busy && <StatusNotice tone="info">{t.probingTip}</StatusNotice>}

          {isTauriEnv && (
            <section className="lg-group">
              <div className="lg-group-header">
                <h3 className="lg-group-title">{t.savedProfilesTitle}</h3>
                <div className="lg-action-row">
                  <PanelButton size="xs" disabled={importDisabled} onClick={() => void handleImport('directory')}>
                    {t.importDirBtn}
                  </PanelButton>
                  <PanelButton size="xs" disabled={importDisabled} onClick={() => void handleImport('archive')}>
                    {t.importZipBtn}
                  </PanelButton>
                  {localDefaultDir && (
                    <PanelButton
                      size="xs"
                      disabled={importDisabled}
                      onClick={() => void handleImport('directory', localDefaultDir)}
                    >
                      {t.detectLocalBtn}
                    </PanelButton>
                  )}
                </div>
              </div>

              <div className="lg-group-list">
                {profiles.length === 0 ? (
                  <span className="muted-subtitle">{t.noSavedProfiles}</span>
                ) : (
                  profiles.map((p) => {
                    const isSelected = selectedProfile?.id === p.id;
                    return (
                      <div key={p.id} className={`profile-row ${isSelected ? 'selected' : ''}`}>
                        <div className="profile-meta">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13.5px] font-semibold text-neutral-900">{p.label}</span>
                            <span className="text-[11.5px] text-neutral-500">
                              {p.sourceKind === 'zip' ? t.sourceZip : t.sourceDir}
                            </span>
                            {!p.validOnDisk && <StatusText tone="danger">{t.missingOnDisk}</StatusText>}
                          </div>
                          <div className="mono-small truncate" title={p.firmwareDir}>
                            {p.firmwareDir}
                          </div>
                        </div>
                        <div className="lg-action-row shrink-0">
                          {isSelected ? (
                            <span className="px-2 text-[12px] font-medium text-[#007aff]">{t.activeProfileTag}</span>
                          ) : (
                            <PanelButton size="xs" onClick={() => updatePrefs({ activeFirmwareId: p.id })}>
                              {t.useProfileBtn}
                            </PanelButton>
                          )}
                          <PanelButton
                            size="xs"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => void handleRemove(p.id)}
                          >
                            {t.removeProfileBtn}
                          </PanelButton>
                        </div>
                      </div>
                    );
                  })
                )}

                {probeSummary && (
                  <div className="flex flex-col gap-2 border-t border-black/[0.06] pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <StatusText tone="ok" dot>
                        {t.probeVerified} · {totalMiB} MiB
                      </StatusText>
                      <PanelButton size="xs" variant="ghost" onClick={() => setShowProbeDetail((v) => !v)}>
                        {showProbeDetail ? t.hideDetails : t.showDetails}
                      </PanelButton>
                    </div>
                    {showProbeDetail && (
                      <div className="probe-grid pt-1">
                        <span className="kv-label">ROM</span>
                        <span className="mono-small">
                          {(probeSummary.rom.bytes / 1024 / 1024).toFixed(2)} MiB ·{' '}
                          {probeSummary.rom.sha256.slice(0, 12)}
                        </span>
                        <span className="kv-label">SECONDARY</span>
                        <span className="mono-small">
                          {(probeSummary.secondaryRom.bytes / 1024 / 1024).toFixed(2)} MiB ·{' '}
                          {probeSummary.secondaryRom.sha256.slice(0, 12)}
                        </span>
                        <span className="kv-label">PAGING</span>
                        <span className="mono-small">
                          {(probeSummary.demandPagingRom0.bytes / 1024 / 1024).toFixed(2)} MiB ·{' '}
                          {probeSummary.demandPagingRom0.sha256.slice(0, 12)}
                        </span>
                        <span className="kv-label">{t.symbolsLabel}</span>
                        <span className="mono-small">
                          {probeSummary.symbols.name} ({probeSummary.symbols.count}) ·{' '}
                          {probeSummary.factoryArchive ? t.factoryFound : t.factoryMissing}
                        </span>
                        <span className="kv-label">{t.milestonesLabel}</span>
                        <span className="mono-small">
                          {MILESTONE_KEYS.filter((mk) => Boolean(probeSummary.milestones[mk])).length} /{' '}
                          {MILESTONE_KEYS.length}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}

          <section className="lg-group">
            <div className="lg-group-header">
              <h3 className="lg-group-title">{t.bootOptionsTitle}</h3>
            </div>
            <div className="lg-group-list">
              <PanelSwitch
                checked={bootOptions.skipBootAnim}
                onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: checked } })}
                label={t.optSkipBootAnim}
              />
              <PanelSwitch
                checked={bootOptions.virtualSim}
                onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: checked } })}
                label={t.optVirtualSim}
              />
              <PanelSwitch
                checked={bootOptions.enableNet}
                onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: checked } })}
                label={t.optEnableNet}
              />
              {isTauriEnv && (
                <div className="lg-row">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-neutral-900">{t.optSdCard}</div>
                    <div className="muted-subtitle truncate" title={bootOptions.sdImg ?? undefined}>
                      {sdFileName ?? t.notSelected}
                    </div>
                  </div>
                  <div className="lg-action-row shrink-0">
                    <PanelButton size="xs" onClick={() => void handlePickSd()}>
                      {t.pickSdBtn}
                    </PanelButton>
                    {bootOptions.sdImg && (
                      <PanelButton
                        size="xs"
                        variant="ghost"
                        onClick={() => updatePrefs({ bootOptions: { ...bootOptions, sdImg: null } })}
                      >
                        {t.clearSdBtn}
                      </PanelButton>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose variant="quiet" disabled={busy} onClick={handleTryMock}>
            {t.tryMockBtn}
          </GlassDialogClose>
          {isTauriEnv && (
            <GlassDialogClose
              variant="solid"
              disabled={!complianceAccepted || !selectedProfile?.validOnDisk || busy}
              onClick={() => void handleSaveAndBoot()}
            >
              {t.saveAndBootBtn}
            </GlassDialogClose>
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
