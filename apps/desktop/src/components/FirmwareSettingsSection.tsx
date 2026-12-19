import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { StatusNotice, StatusText, Switch } from '@bbk-cappuccino/ui';
import { type FirmwareProbeResultDto_Serialize, commands } from '@/bindings';
import {
  SettingsActionRow,
  SettingsGroup,
  SettingsInfoRow,
  SettingsNavRow,
  type SettingsSubpageId,
} from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES } from '@/i18n';
import { useAppStore, useResolvedLocale } from '@/stores/useAppStore';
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
  subpage?: SettingsSubpageId | null;
  highlightAnchor?: string | null;
  onNavigateSubpage?: (subpage: SettingsSubpageId) => void;
  onBack?: () => void;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
  onToggleSd: () => void;
  onPickSdDir: () => void;
  onClearSdDir: () => void;
}

/** 统一设置页「固件与存储」页签：纯 iOS 分组行 + 固件详情/SD 卡二级页 + 开关式合规确认 */
export function FirmwareSettingsSection({
  isTauriEnv,
  subpage = null,
  highlightAnchor,
  onNavigateSubpage,
  onBack,
  onBootFirmware,
  onToggleSd,
  onPickSdDir,
  onClearSdDir,
}: FirmwareSettingsSectionProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const locale = useResolvedLocale();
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
  const [probeRecord, setProbeRecord] = useState<{ dir: string; result: FirmwareProbeResultDto_Serialize } | null>(
    null,
  );

  const t = MESSAGES[locale];
  const probeSummary = probeRecord && probeRecord.dir === firmwareDir ? probeRecord.result : null;
  const errorMsg =
    errorRecord && (errorRecord.dir === firmwareDir || errorRecord.dir === null) ? errorRecord.message : null;
  const isProbing = Boolean(open && isTauriEnv && firmwareDir && !probeSummary && !errorMsg);
  const busy = picking || isProbing;

  // Why: 打开固件页签时若发现设置尚未水合（如偶发初始化失败或热更新重置 store），主动触发补拉以解除操作禁用态。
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

  if (subpage === 'firmware-detail') {
    return (
      <>
        <SettingsGroup title={t.firmwareDirTitle}>
          <SettingsInfoRow
            label={t.firmwareDirLabel}
            value={firmwareFolderName ?? t.notSelected}
            description={firmwareDir ?? undefined}
            title={firmwareDir ?? undefined}
          />
          {probeSummary && (
            <>
              <SettingsInfoRow
                label={t.sdStatusLabel}
                value={
                  <StatusText tone="ok" dot>
                    {t.probeVerified} · {totalMiB} MiB
                  </StatusText>
                }
              />
              <SettingsInfoRow
                label="ROM"
                mono
                value={`${(probeSummary.rom.bytes / 1024 / 1024).toFixed(2)} MiB · ${probeSummary.rom.sha256.slice(0, 12)}`}
              />
              <SettingsInfoRow
                label="SECONDARY"
                mono
                value={`${(probeSummary.secondaryRom.bytes / 1024 / 1024).toFixed(2)} MiB · ${probeSummary.secondaryRom.sha256.slice(0, 12)}`}
              />
              <SettingsInfoRow
                label="PAGING"
                mono
                value={`${(probeSummary.demandPagingRom0.bytes / 1024 / 1024).toFixed(2)} MiB · ${probeSummary.demandPagingRom0.sha256.slice(0, 12)}`}
              />
              <SettingsInfoRow
                label={t.symbolsLabel}
                mono
                value={`${probeSummary.symbols.name} (${probeSummary.symbols.count}) · ${
                  hasFactoryData ? t.factoryFound : t.factoryMissing
                }`}
              />
              <SettingsInfoRow
                label={t.milestonesLabel}
                mono
                value={`${MILESTONE_KEYS.filter((mk) => Boolean(probeSummary.milestones[mk])).length} / ${MILESTONE_KEYS.length}`}
              />
            </>
          )}
        </SettingsGroup>

        {probeSummary && !hasFactoryData && <StatusNotice tone="warn">{t.factoryMissingHint}</StatusNotice>}
        {errorMsg && <StatusNotice tone="danger">{errorMsg}</StatusNotice>}

        <SettingsGroup>
          <SettingsActionRow
            label={t.changeFolderBtn}
            tone="accent"
            disabled={!hydrated || busy}
            onClick={() => void handlePickFirmwareDir()}
          />
          {firmwareDir && (
            <SettingsActionRow
              label={t.clearFirmwareBtn}
              tone="danger"
              disabled={busy}
              onClick={() => {
                handleClearFirmwareDir();
                onBack?.();
              }}
            />
          )}
        </SettingsGroup>
      </>
    );
  }

  if (subpage === 'sd-card') {
    return (
      <>
        <SettingsGroup title={t.sdCardTitle} footer={sdRequiresReset ? t.sdResetToast : undefined}>
          <SettingsInfoRow
            label={t.sdStatusLabel}
            value={
              <StatusText tone={sdMounted ? 'ok' : 'neutral'} dot>
                {sdMounted ? t.sdMountedPrefix : t.sdNotMounted}
              </StatusText>
            }
          />
          <SettingsInfoRow
            label={t.optSdCard}
            description={effectiveSdPath ?? undefined}
            value={sdFolderName ?? t.notSelected}
            title={effectiveSdPath ?? undefined}
          />
        </SettingsGroup>

        <SettingsGroup>
          {(sdMounted || Boolean(bootOptions.sdDir)) && (
            <SettingsActionRow
              label={sdMounted ? t.sdEjectBtn : t.sdInsertBtn}
              tone={sdMounted ? 'danger' : 'accent'}
              onClick={onToggleSd}
            />
          )}
          <SettingsActionRow label={t.pickSdBtn} tone="accent" onClick={onPickSdDir} />
          {bootOptions.sdDir && <SettingsActionRow label={t.clearSdBtn} tone="danger" onClick={onClearSdDir} />}
        </SettingsGroup>
      </>
    );
  }

  return (
    <>
      {!hydrated && hydrateError && (
        <SettingsGroup footer={hydrateError}>
          <SettingsActionRow
            label={t.retryBtn}
            description={t.settingsLoadFailed}
            tone="accent"
            disabled={hydrating}
            onClick={() => void ensureHydrated(isTauriEnv, { force: true })}
          />
        </SettingsGroup>
      )}

      {isTauriEnv && (
        <SettingsGroup
          title={t.firmwareDirTitle}
          anchor="firmware-directory"
          highlighted={highlightAnchor === 'firmware-directory'}
        >
          {firmwareDir ? (
            <SettingsNavRow
              label={t.firmwareDirLabel}
              description={firmwareSubtitle}
              title={firmwareDir}
              value={
                probeSummary ? (
                  <StatusText tone="ok" dot>
                    {t.probeVerified}
                  </StatusText>
                ) : busy ? (
                  t.probingTip
                ) : (
                  <StatusText tone="danger" dot>
                    {t.probeFailedShort}
                  </StatusText>
                )
              }
              onClick={() => onNavigateSubpage?.('firmware-detail')}
            />
          ) : (
            <SettingsActionRow
              label={t.pickFirmwareFolderBtn}
              description={t.notSelected}
              tone="accent"
              disabled={!hydrated || busy}
              onClick={() => void handlePickFirmwareDir()}
            />
          )}
        </SettingsGroup>
      )}
      {probeSummary && !hasFactoryData && <StatusNotice tone="warn">{t.factoryMissingHint}</StatusNotice>}
      {errorMsg && <StatusNotice tone="danger">{errorMsg}</StatusNotice>}

      <SettingsGroup
        title={t.bootOptionsTitle}
        anchor="firmware-boot"
        highlighted={highlightAnchor === 'firmware-boot'}
        footer={t.bootFlagsHint}
      >
        <Switch
          size="sm"
          labelSide="left"
          color="#34c759"
          checked={bootOptions.skipBootAnim}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: checked } })}
          label={t.optSkipBootAnim}
        />
        <Switch
          size="sm"
          labelSide="left"
          color="#34c759"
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
        <Switch
          size="sm"
          labelSide="left"
          color="#34c759"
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
        <SettingsNavRow
          label={t.optSdCard}
          title={effectiveSdPath ?? undefined}
          value={sdMounted ? t.sdMountedPrefix : t.sdNotMounted}
          onClick={() => onNavigateSubpage?.('sd-card')}
        />
      </SettingsGroup>

      {/* Why: 合规确认融入 iOS Switch 行与脚注，取消割裂的独立复选框小卡片；确认后收敛为底部单行脚注。 */}
      {!complianceAccepted && (
        <SettingsGroup footer={t.complianceBody}>
          <Switch
            size="sm"
            labelSide="left"
            color="#34c759"
            disabled={!hydrated || busy}
            checked={complianceAccepted}
            onChange={(checked) => updatePrefs({ complianceAccepted: checked }, true)}
            label={t.complianceCheck}
          />
        </SettingsGroup>
      )}

      <SettingsGroup footer={complianceAccepted ? t.complianceFooterAccepted : undefined}>
        {isTauriEnv && (
          <SettingsActionRow
            label={t.saveAndBootBtn}
            tone="accent"
            align="center"
            disabled={!complianceAccepted || !firmwareDir || !probeSummary || busy}
            onClick={() => void handleSaveAndBoot()}
          />
        )}
        <SettingsActionRow label={t.tryMockBtn} tone="neutral" align="center" disabled={busy} onClick={handleTryMock} />
      </SettingsGroup>
    </>
  );
}
