import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { StatusText, Action, SurfaceDialog, StatusNotice, Checkbox, Switch } from '@bbk-cappuccino/ui';
import { type FirmwareProbeResultDto_Serialize, type FirmwareProfileDto_Serialize, commands } from '@/bindings';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState } from '@/types';

const MILESTONE_KEYS = ['INT_Initialize', 'MMI_task', 'IdleTask', 'EntryIdleScreen'] as const;

export interface FirmwareWizardModalProps {
  glassRendering: boolean;
  isTauriEnv: boolean;
  onRefreshProfiles: () => Promise<FirmwareProfileDto_Serialize[]>;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
}

/** 首次引导与日常固件管理三段式弹窗（合规确认 / 目录与 ZIP 导入 / 探测摘要与开机参数） */
export function FirmwareWizardModal({
  glassRendering,
  isTauriEnv,
  onRefreshProfiles,
  onBootFirmware,
}: FirmwareWizardModalProps) {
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

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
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

  return (
    <SurfaceDialog
      key={String(glassRendering)}
      open={open}
      title={t.wizardTitle}
      subtitle={t.wizardSubtitle}
      closable={!busy && (complianceAccepted || !isTauriEnv)}
      onClose={() => setWizardOpen(false)}
      closeLabel={t.closeBtn}
      returnFocus={() => document.getElementById('more-control')}
      footer={
        <>
          <Action disabled={busy} onClick={handleTryMock}>
            {t.tryMockBtn}
          </Action>
          {isTauriEnv && (
            <Action
              emphasis="primary"
              disabled={!complianceAccepted || !selectedProfile?.validOnDisk || busy}
              onClick={() => void handleSaveAndBoot()}
            >
              {t.saveAndBootBtn}
            </Action>
          )}
        </>
      }
    >
      <StatusNotice tone="warn" title={t.complianceTitle}>
        <div>{t.complianceBody}</div>
        <Checkbox
          size="sm"
          disabled={!hydrated || busy}
          checked={complianceAccepted}
          onChange={(checked) => updatePrefs({ complianceAccepted: checked })}
          label={t.complianceCheck}
        />
      </StatusNotice>

      {errorMsg && <StatusNotice tone="danger">{errorMsg}</StatusNotice>}
      {busy && <StatusNotice tone="info">{t.probingTip}</StatusNotice>}

      {isTauriEnv && (
        <section className="wizard-section">
          <div className="section-header-row">
            <h3>{t.savedProfilesTitle}</h3>
            <div className="row">
              <Action
                size="sm"
                disabled={!hydrated || !complianceAccepted || busy}
                onClick={() => void handleImport('directory')}
              >
                {t.importDirBtn}
              </Action>
              <Action
                size="sm"
                disabled={!hydrated || !complianceAccepted || busy}
                onClick={() => void handleImport('archive')}
              >
                {t.importZipBtn}
              </Action>
              {localDefaultDir && (
                <Action
                  size="sm"
                  emphasis="primary"
                  disabled={!hydrated || !complianceAccepted || busy}
                  onClick={() => void handleImport('directory', localDefaultDir)}
                >
                  {t.detectLocalBtn}
                </Action>
              )}
            </div>
          </div>

          {profiles.length === 0 ? (
            <div className="muted-box">{t.noSavedProfiles}</div>
          ) : (
            <div className="profile-list">
              {profiles.map((p) => {
                const isSelected = selectedProfile?.id === p.id;
                return (
                  <div key={p.id} className={`profile-row ${isSelected ? 'selected' : ''}`}>
                    <div className="profile-meta">
                      <div className="row">
                        <strong>{p.label}</strong>
                        <StatusText tone="accent">{p.sourceKind === 'zip' ? t.sourceZip : t.sourceDir}</StatusText>
                        {!p.validOnDisk && <StatusText tone="danger">{t.missingOnDisk}</StatusText>}
                      </div>
                      <div className="mono-small">
                        {p.firmwareDir} · {t.symbolsLabel}: {p.symbolsCount}
                      </div>
                    </div>
                    <div className="row">
                      <Action
                        size="sm"
                        aria-pressed={isSelected}
                        onClick={() => updatePrefs({ activeFirmwareId: p.id })}
                      >
                        {t.useProfileBtn}
                      </Action>
                      <Action size="sm" emphasis="danger" disabled={busy} onClick={() => void handleRemove(p.id)}>
                        {t.removeProfileBtn}
                      </Action>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {probeSummary && (
        <section className="wizard-section">
          <h3>{t.probeResultTitle}</h3>
          <div className="probe-grid">
            <span>ROM</span>
            <span className="mono-small">
              {(probeSummary.rom.bytes / 1024 / 1024).toFixed(2)} MiB · {probeSummary.rom.sha256.slice(0, 12)}
            </span>
            <span>SECONDARY_ROM</span>
            <span className="mono-small">
              {(probeSummary.secondaryRom.bytes / 1024 / 1024).toFixed(2)} MiB ·{' '}
              {probeSummary.secondaryRom.sha256.slice(0, 12)}
            </span>
            <span>DEMAND_PAGING</span>
            <span className="mono-small">
              {(probeSummary.demandPagingRom0.bytes / 1024 / 1024).toFixed(2)} MiB ·{' '}
              {probeSummary.demandPagingRom0.sha256.slice(0, 12)}
            </span>
            <span>{t.symbolsLabel}</span>
            <span className="mono-small">
              {probeSummary.symbols.name} ({probeSummary.symbols.count}) ·{' '}
              {probeSummary.factoryArchive ? t.factoryFound : t.factoryMissing}
            </span>
          </div>
          <div className="row" style={{ marginTop: '6px' }}>
            {MILESTONE_KEYS.map((mk) => (
              <StatusText key={mk} tone={probeSummary.milestones[mk] ? 'ok' : 'warn'}>
                {mk}: {probeSummary.milestones[mk] ?? '—'}
              </StatusText>
            ))}
          </div>
        </section>
      )}

      <section className="wizard-section">
        <h3>{t.bootOptionsTitle}</h3>
        <Switch
          size="sm"
          checked={bootOptions.skipBootAnim}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: checked } })}
          label={t.optSkipBootAnim}
          labelSide="left"
        />
        <Switch
          size="sm"
          checked={bootOptions.virtualSim}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: checked } })}
          label={t.optVirtualSim}
          labelSide="left"
        />
        <Switch
          size="sm"
          checked={bootOptions.enableNet}
          onChange={(checked) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: checked } })}
          label={t.optEnableNet}
          labelSide="left"
        />
        {isTauriEnv && (
          <div className="row" style={{ justifyContent: 'space-between', marginTop: '4px' }}>
            <span className="mono-small">
              {t.optSdCard}: {bootOptions.sdImg ?? '—'}
            </span>
            <div className="row">
              <Action size="sm" onClick={() => void handlePickSd()}>
                {t.pickSdBtn}
              </Action>
              {bootOptions.sdImg && (
                <Action size="sm" onClick={() => updatePrefs({ bootOptions: { ...bootOptions, sdImg: null } })}>
                  {t.clearSdBtn}
                </Action>
              )}
            </div>
          </div>
        )}
      </section>
    </SurfaceDialog>
  );
}
