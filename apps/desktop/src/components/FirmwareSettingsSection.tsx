import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { Checkbox, PanelButton, PanelSwitch, StatusNotice, StatusText } from '@bbk-cappuccino/ui';
import { type FirmwareProbeResultDto_Serialize, commands } from '@/bindings';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState } from '@/types';

const MILESTONE_KEYS = ['INT_Initialize', 'MMI_task', 'IdleTask', 'EntryIdleScreen'] as const;

function extractFolderName(path: string | null): string | null {
  if (!path) return null;
  const trimmed = path.replace(/[/\\]+$/, '');
  return trimmed.split(/[/\\]/).pop() ?? trimmed;
}

export interface FirmwareSettingsSectionProps {
  isTauriEnv: boolean;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
  onToggleSd: () => void;
  onPickSdDir: () => void;
  onClearSdDir: () => void;
}

/** 统一设置页「固件」页签：单目录固件选择（对齐 SD 卡目录交互）、启动选项与轻量合规确认 */
export function FirmwareSettingsSection({
  isTauriEnv,
  onBootFirmware,
  onToggleSd,
  onPickSdDir,
  onClearSdDir,
}: FirmwareSettingsSectionProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useAppStore((s) => s.locale);
  const hydrated = useAppStore((s) => s.hydrated);
  const hydrating = useAppStore((s) => s.hydrating);
  const hydrateError = useAppStore((s) => s.hydrateError);
  const complianceAccepted = useAppStore((s) => s.complianceAccepted);
  const firmwareDir = useAppStore((s) => s.firmwareDir);
  const bootOptions = useAppStore((s) => s.bootOptions);
  const ensureHydrated = useAppStore((s) => s.ensureHydrated);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const clearFirmwareDir = useAppStore((s) => s.clearFirmwareDir);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const sdMounted = useEmulatorStore((s) => s.sdMounted);
  const sdDir = useEmulatorStore((s) => s.sdDir);
  const sdRequiresReset = useEmulatorStore((s) => s.sdRequiresReset);
  const setTransportMode = useEmulatorStore((s) => s.setTransportMode);

  const [picking, setPicking] = useState(false);
  const [errorRecord, setErrorRecord] = useState<{ dir: string | null; message: string } | null>(null);
  const [showProbeDetail, setShowProbeDetail] = useState(false);
  const [probeRecord, setProbeRecord] = useState<{ dir: string; result: FirmwareProbeResultDto_Serialize } | null>(
    null,
  );

  const t = MESSAGES[locale];
  const probeSummary = probeRecord && probeRecord.dir === firmwareDir ? probeRecord.result : null;
  const errorMsg =
    errorRecord && (errorRecord.dir === firmwareDir || errorRecord.dir === null) ? errorRecord.message : null;
  const isProbing = Boolean(open && isTauriEnv && firmwareDir && !probeSummary && !errorMsg);
  const busy = picking || isProbing;

  // Why: 打开固件页签时若发现设置尚未水合（如偶发初始化失败或热更新重置 store），主动触发补拉以解除按钮与复选框禁用态。
  useEffect(() => {
    if (!open || hydrated || hydrating || hydrateError) return;
    void ensureHydrated(isTauriEnv);
  }, [open, hydrated, hydrating, hydrateError, ensureHydrated, isTauriEnv]);

  useEffect(() => {
    if (!open || !isTauriEnv || !firmwareDir) {
      return;
    }
    if (probeRecord?.dir === firmwareDir) {
      return;
    }
    let cancelled = false;
    void commands
      .firmwareProbe(firmwareDir)
      .then((res) => {
        if (!cancelled) {
          setProbeRecord({ dir: firmwareDir, result: res });
          setErrorRecord(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setProbeRecord(null);
          setErrorRecord({ dir: firmwareDir, message: String(err) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, isTauriEnv, firmwareDir, probeRecord]);

  const handlePickFirmwareDir = async () => {
    if (!isTauriEnv || !hydrated || busy) return;
    setErrorRecord(null);
    setPicking(true);
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
      });
      if (typeof selected !== 'string' || !selected) return;
      const probe = await commands.firmwareProbe(selected);
      const resolvedDir = probe.firmwareDir || selected;
      updatePrefs({ firmwareDir: resolvedDir }, true);
      setProbeRecord({ dir: resolvedDir, result: probe });
      setErrorRecord(null);
    } catch (err) {
      setErrorRecord({ dir: null, message: String(err) });
    } finally {
      setPicking(false);
    }
  };

  const handleClearFirmwareDir = () => {
    if (busy) return;
    clearFirmwareDir();
    setProbeRecord(null);
    setErrorRecord(null);
    setShowProbeDetail(false);
  };

  const handleSaveAndBoot = async () => {
    if (!complianceAccepted || !firmwareDir || !probeSummary) return;
    updatePrefs(
      {
        complianceAccepted: true,
        firmwareDir,
        bootOptions,
      },
      true,
    );
    setTransportMode('tauri');
    setSettingsOpen(false);
    await onBootFirmware(firmwareDir, bootOptions);
  };

  const handleTryMock = () => {
    setTransportMode('mock');
    setSettingsOpen(false);
  };

  const totalMiB = probeSummary
    ? (
        (probeSummary.rom.bytes + probeSummary.secondaryRom.bytes + probeSummary.demandPagingRom0.bytes) /
        1024 /
        1024
      ).toFixed(1)
    : null;
  const firmwareFolderName = extractFolderName(firmwareDir);
  const effectiveSdPath = bootOptions.sdDir ?? sdDir;
  const sdFolderName = extractFolderName(effectiveSdPath);
  const hasFactoryData = Boolean(probeSummary?.factoryConfigDir || probeSummary?.factoryArchive);

  const firmwareSubtitle = !firmwareDir
    ? t.notSelected
    : busy
      ? `${firmwareFolderName} · ${t.probingTip}`
      : probeSummary
        ? `${firmwareFolderName} · ${totalMiB} MiB`
        : `${firmwareFolderName} · ${t.probeFailedShort}`;

  return (
    <>
      {!hydrated && hydrateError && (
        <StatusNotice
          tone="danger"
          title={t.settingsLoadFailed}
          actions={
            <PanelButton
              size="xs"
              disabled={hydrating}
              onClick={() => void ensureHydrated(isTauriEnv, { force: true })}
            >
              {t.retryBtn}
            </PanelButton>
          }
        >
          {hydrateError}
        </StatusNotice>
      )}

      {isTauriEnv && (
        <section className="lg-group">
          <div className="lg-group-header">
            <h3 className="lg-group-title">{t.firmwareDirTitle}</h3>
          </div>
          <div className="lg-group-list">
            <div className="lg-row">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-neutral-900">{t.firmwareDirLabel}</div>
                <div className="muted-subtitle truncate" title={firmwareDir ?? undefined}>
                  {firmwareSubtitle}
                </div>
              </div>
              <div className="lg-action-row shrink-0">
                <PanelButton size="xs" disabled={!hydrated || busy} onClick={() => void handlePickFirmwareDir()}>
                  {t.pickSdBtn}
                </PanelButton>
                {firmwareDir && (
                  <PanelButton size="xs" variant="ghost" disabled={busy} onClick={handleClearFirmwareDir}>
                    {t.clearSdBtn}
                  </PanelButton>
                )}
              </div>
            </div>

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
                      {hasFactoryData ? t.factoryFound : t.factoryMissing}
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
          {errorMsg && <StatusNotice tone="danger">{errorMsg}</StatusNotice>}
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
                  ? `${sdFolderName ?? 'SD'} · ${t.sdMountedPrefix}${sdRequiresReset ? ` · ${t.sdPendingReset}` : ''}`
                  : (sdFolderName ?? t.sdNotMounted)}
              </div>
            </div>
            <div className="lg-action-row shrink-0">
              {(sdMounted || Boolean(bootOptions.sdDir)) && (
                <PanelButton size="xs" variant={sdMounted ? 'destructive' : 'quiet'} onClick={onToggleSd}>
                  {sdMounted ? t.sdEjectBtn : t.sdInsertBtn}
                </PanelButton>
              )}
              <PanelButton size="xs" onClick={onPickSdDir}>
                {t.pickSdBtn}
              </PanelButton>
              {bootOptions.sdDir && (
                <PanelButton size="xs" variant="ghost" onClick={onClearSdDir}>
                  {t.clearSdBtn}
                </PanelButton>
              )}
            </div>
          </div>
        </div>
        <small className="muted-subtitle">{t.bootFlagsHint}</small>
      </section>

      {/* Why: 保留合规声明与合法持有确认，但不再以顶部独立卡片或弹窗锁死打断体验；未确认时在操作栏前轻量勾选，确认后收敛为单行底部脚注。 */}
      <div className="flex flex-col gap-2.5 pt-1">
        {!complianceAccepted ? (
          <div className="flex flex-col gap-1.5 rounded-xl bg-black/[0.03] px-3 py-2.5">
            <small className="muted-subtitle">{t.complianceBody}</small>
            <Checkbox
              size="sm"
              disabled={!hydrated || busy}
              checked={complianceAccepted}
              onChange={(checked) => updatePrefs({ complianceAccepted: checked }, true)}
              label={t.complianceCheck}
            />
          </div>
        ) : (
          <small className="muted-subtitle">{t.complianceFooterAccepted}</small>
        )}

        <div className="lg-action-row justify-end">
          <PanelButton size="sm" variant="quiet" disabled={busy} onClick={handleTryMock}>
            {t.tryMockBtn}
          </PanelButton>
          {isTauriEnv && (
            <PanelButton
              size="sm"
              variant="solid"
              disabled={!complianceAccepted || !firmwareDir || !probeSummary || busy}
              onClick={() => void handleSaveAndBoot()}
            >
              {t.saveAndBootBtn}
            </PanelButton>
          )}
        </div>
      </div>
    </>
  );
}
