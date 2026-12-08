import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { Badge, Button, Modal, NoticeBanner } from '@bbk-cappuccino/ui';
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

/** 首次引导与日常固件管理三段式弹窗（合规确认 / 目录与 ZIP 导入 / 探测摘要与开机参数） */
export function FirmwareWizardModal({ isTauriEnv, onRefreshProfiles, onBootFirmware }: FirmwareWizardModalProps) {
  const open = useAppStore((s) => s.wizardOpen);
  const locale = useAppStore((s) => s.locale);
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

  const handleImportDir = async (explicitDir?: string) => {
    if (!isTauriEnv) return;
    setErrorMsg(null);
    const dir = explicitDir ?? (await openDialog({ directory: true, multiple: false }));
    if (typeof dir !== 'string' || !dir) return;
    setBusy(true);
    try {
      const profile = await commands.firmwareImportDir(dir, explicitDir ? 'Local Default' : null);
      await handleImportResult(profile);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportZip = async () => {
    if (!isTauriEnv) return;
    setErrorMsg(null);
    const zipPath = await openDialog({
      directory: false,
      multiple: false,
      filters: [{ name: 'Firmware Archive (.zip)', extensions: ['zip', 'rar'] }],
    });
    if (typeof zipPath !== 'string' || !zipPath) return;
    setBusy(true);
    try {
      const profile = await commands.firmwareImportZip(zipPath, null);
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
    <Modal
      open={open}
      title={t.wizardTitle}
      subtitle={t.wizardSubtitle}
      closable={complianceAccepted || !isTauriEnv}
      onClose={() => setWizardOpen(false)}
      closeLabel={t.closeBtn}
      footer={
        <>
          <Button onClick={handleTryMock}>{t.tryMockBtn}</Button>
          {isTauriEnv && (
            <Button
              variant="primary"
              disabled={!complianceAccepted || !selectedProfile?.validOnDisk || busy}
              onClick={() => void handleSaveAndBoot()}
            >
              {t.saveAndBootBtn}
            </Button>
          )}
        </>
      }
    >
      <NoticeBanner tone="warn" title={t.complianceTitle}>
        <div>{t.complianceBody}</div>
        <label className="checkbox-row" style={{ marginTop: '8px' }}>
          <input
            type="checkbox"
            checked={complianceAccepted}
            onChange={(ev) => updatePrefs({ complianceAccepted: ev.target.checked })}
          />
          <span>{t.complianceCheck}</span>
        </label>
      </NoticeBanner>

      {errorMsg && <NoticeBanner tone="danger">{errorMsg}</NoticeBanner>}
      {busy && <NoticeBanner tone="info">{t.probingTip}</NoticeBanner>}

      {isTauriEnv && (
        <section className="wizard-section">
          <div className="section-header-row">
            <h3>{t.savedProfilesTitle}</h3>
            <div className="row">
              <Button size="sm" disabled={busy} onClick={() => void handleImportDir()}>
                {t.importDirBtn}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void handleImportZip()}>
                {t.importZipBtn}
              </Button>
              {localDefaultDir && (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  onClick={() => void handleImportDir(localDefaultDir)}
                >
                  {t.detectLocalBtn}
                </Button>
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
                        <Badge tone="accent">{p.sourceKind === 'zip' ? t.sourceZip : t.sourceDir}</Badge>
                        {!p.validOnDisk && <Badge tone="danger">{t.missingOnDisk}</Badge>}
                      </div>
                      <div className="mono-small">
                        {p.firmwareDir} · {t.symbolsLabel}: {p.symbolsCount}
                      </div>
                    </div>
                    <div className="row">
                      <Button size="sm" active={isSelected} onClick={() => updatePrefs({ activeFirmwareId: p.id })}>
                        {t.useProfileBtn}
                      </Button>
                      <Button size="sm" variant="danger" disabled={busy} onClick={() => void handleRemove(p.id)}>
                        {t.removeProfileBtn}
                      </Button>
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
              <Badge key={mk} tone={probeSummary.milestones[mk] ? 'ok' : 'warn'}>
                {mk}: {probeSummary.milestones[mk] ?? '—'}
              </Badge>
            ))}
          </div>
        </section>
      )}

      <section className="wizard-section">
        <h3>{t.bootOptionsTitle}</h3>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={bootOptions.skipBootAnim}
            onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, skipBootAnim: ev.target.checked } })}
          />
          <span>{t.optSkipBootAnim}</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={bootOptions.virtualSim}
            onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, virtualSim: ev.target.checked } })}
          />
          <span>{t.optVirtualSim}</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={bootOptions.enableNet}
            onChange={(ev) => updatePrefs({ bootOptions: { ...bootOptions, enableNet: ev.target.checked } })}
          />
          <span>{t.optEnableNet}</span>
        </label>
        {isTauriEnv && (
          <div className="row" style={{ justifyContent: 'space-between', marginTop: '4px' }}>
            <span className="mono-small">
              {t.optSdCard}: {bootOptions.sdImg ?? '—'}
            </span>
            <div className="row">
              <Button size="sm" onClick={() => void handlePickSd()}>
                {t.pickSdBtn}
              </Button>
              {bootOptions.sdImg && (
                <Button size="sm" onClick={() => updatePrefs({ bootOptions: { ...bootOptions, sdImg: null } })}>
                  {t.clearSdBtn}
                </Button>
              )}
            </div>
          </div>
        )}
      </section>
    </Modal>
  );
}
