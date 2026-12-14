import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { Checkbox, PanelButton, PanelSwitch, StatusNotice, StatusText } from '@bbk-cappuccino/ui';
import { type FirmwareProbeResultDto_Serialize, type FirmwareProfileDto_Serialize, commands } from '@/bindings';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState } from '@/types';

const MILESTONE_KEYS = ['INT_Initialize', 'MMI_task', 'IdleTask', 'EntryIdleScreen'] as const;

export interface FirmwareSettingsSectionProps {
  isTauriEnv: boolean;
  onRefreshProfiles: () => Promise<FirmwareProfileDto_Serialize[]>;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
  onToggleSd: () => void;
  onPickSdImage: () => void;
}

/** 统一设置页「固件」页签：合规声明、固件管理与全应用唯一一处「启动选项」 */
export function FirmwareSettingsSection({
  isTauriEnv,
  onRefreshProfiles,
  onBootFirmware,
  onToggleSd,
  onPickSdImage,
}: FirmwareSettingsSectionProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
  const hydrated = useAppStore((s) => s.hydrated);
  const complianceAccepted = useAppStore((s) => s.complianceAccepted);
  const activeFirmwareId = useAppStore((s) => s.activeFirmwareId);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const profiles = useEmulatorStore((s) => s.firmwareProfiles);
  const localDefaultDir = useEmulatorStore((s) => s.localDefaultFirmwareDir);
  const sdMounted = useEmulatorStore((s) => s.sdMounted);
  const sdImage = useEmulatorStore((s) => s.sdImage);
  const sdRequiresReset = useEmulatorStore((s) => s.sdRequiresReset);
  const setTransportMode = useEmulatorStore((s) => s.setTransportMode);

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
    setSettingsOpen(false);
    await onBootFirmware(selectedProfile.firmwareDir, bootOptions);
  };

  const handleTryMock = () => {
    setTransportMode('mock');
    setSettingsOpen(false);
  };

  const importDisabled = !hydrated || !complianceAccepted || busy;
  const totalMiB = probeSummary
    ? (
        (probeSummary.rom.bytes + probeSummary.secondaryRom.bytes + probeSummary.demandPagingRom0.bytes) /
        1024 /
        1024
      ).toFixed(1)
    : null;
  const effectiveSdPath = bootOptions.sdImg ?? sdImage;
  const sdFileName = effectiveSdPath ? (effectiveSdPath.split(/[/\\]/).pop() ?? effectiveSdPath) : null;

  return (
    <>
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
      {probeSummary?.factoryArchive?.toLowerCase().endsWith('.rar') && !bootOptions.factoryConfigDir && (
        <StatusNotice tone="info">{t.factoryRarHint}</StatusNotice>
      )}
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
                      {(probeSummary.rom.bytes / 1024 / 1024).toFixed(2)} MiB · {probeSummary.rom.sha256.slice(0, 12)}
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
          {isTauriEnv && (
            <div className="lg-action-row">
              <PanelButton
                size="xs"
                onClick={async () => {
                  try {
                    const dir = await openDialog({ directory: true, multiple: false });
                    if (typeof dir === 'string')
                      updatePrefs({ bootOptions: { ...bootOptions, factoryConfigDir: dir } }, true);
                  } catch (err) {
                    setErrorMsg(String(err));
                  }
                }}
              >
                {t.factoryConfigDir}
              </PanelButton>
              {bootOptions.factoryConfigDir && (
                <>
                  <small>{bootOptions.factoryConfigDir}</small>
                  <PanelButton
                    size="xs"
                    onClick={() => updatePrefs({ bootOptions: { ...bootOptions, factoryConfigDir: null } }, true)}
                  >
                    ×
                  </PanelButton>
                </>
              )}
            </div>
          )}
          <PanelSwitch
            checked={bootOptions.skipBootAnim}
            onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: checked } })}
            label={t.optSkipBootAnim}
          />
          <PanelSwitch
            checked={bootOptions.virtualSim}
            onChange={(checked) =>
              // Why: MT6235B 联网依赖虚拟 SIM 卡，关闭虚拟 SIM 卡时联动关闭允许联网以保持开关与内核行为一致。
              updatePrefs({
                bootOptions: {
                  ...bootOptions,
                  virtualSim: checked,
                  enableNet: checked ? bootOptions.enableNet : false,
                },
              })
            }
            label={t.optVirtualSim}
          />
          <PanelSwitch
            checked={bootOptions.enableNet}
            onChange={(checked) =>
              // Why: 开启允许联网时自动启用虚拟 SIM 卡，避免出现表面未插卡却底层强制注入虚拟 SIM 的认知冲突。
              updatePrefs({
                bootOptions: {
                  ...bootOptions,
                  enableNet: checked,
                  virtualSim: checked ? true : bootOptions.virtualSim,
                },
              })
            }
            label={t.optEnableNet}
          />
          <div className="lg-row">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-neutral-900">{t.optSdCard}</div>
              <div className="muted-subtitle truncate" title={effectiveSdPath ?? undefined}>
                {sdMounted
                  ? `${sdFileName ?? 'virtual-sd.img'} · ${t.sdMountedPrefix}${sdRequiresReset ? ` · ${t.sdPendingReset}` : ''}`
                  : (sdFileName ?? t.sdNotMounted)}
              </div>
            </div>
            <div className="lg-action-row shrink-0">
              <PanelButton size="xs" variant={sdMounted ? 'destructive' : 'quiet'} onClick={onToggleSd}>
                {sdMounted ? t.sdEjectBtn : t.sdInsertBtn}
              </PanelButton>
              <PanelButton size="xs" onClick={onPickSdImage}>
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
        </div>
        <small className="muted-subtitle">{t.bootFlagsHint}</small>
      </section>

      <div className="lg-action-row justify-end pt-1">
        <PanelButton size="sm" variant="quiet" disabled={busy} onClick={handleTryMock}>
          {t.tryMockBtn}
        </PanelButton>
        {isTauriEnv && (
          <PanelButton
            size="sm"
            variant="solid"
            disabled={!complianceAccepted || !selectedProfile?.validOnDisk || busy}
            onClick={() => void handleSaveAndBoot()}
          >
            {t.saveAndBootBtn}
          </PanelButton>
        )}
      </div>
    </>
  );
}
