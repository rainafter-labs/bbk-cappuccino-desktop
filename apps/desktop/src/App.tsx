import { useCallback, useRef, useState } from 'react';
import { I518_KEY_LABELS, type I518SemanticKey } from '@bbk-cappuccino/device-i518';
import { PhoneBenchScene, type SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { BootProgressBadge } from '@/components/BootProgressBadge';
import { DiagnosticsPanel } from '@/components/DiagnosticsPanel';
import { FirmwareWizardModal } from '@/components/FirmwareWizardModal';
import { SettingsModal } from '@/components/SettingsModal';
import { TopControlBar } from '@/components/TopControlBar';
import { useEmuSession } from '@/hooks/useEmuSession';
import { useKeyboardMapping } from '@/hooks/useKeyboardMapping';
import { useP0AutoBench } from '@/hooks/useP0AutoBench';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import { sleep } from '@/utils/timing';

const GLB_URL = '/assets/i518/i518.optimized.glb';

/** BBK i518 桌面壳主应用视图，呈现全屏沉浸式 3D 手机、轻量控制栏、引导向导与可折叠诊断抽屉 */
export function App() {
  const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const cameraMode = useAppStore((s) => s.cameraMode);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const cameraViewNonce = useAppStore((s) => s.cameraViewNonce);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const wizardOpen = useAppStore((s) => s.wizardOpen);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const diagnosticsOpen = useAppStore((s) => s.diagnosticsOpen);
  const altHintsActive = useAppStore((s) => s.altHintsActive);
  const hoveredKey = useAppStore((s) => s.hoveredKey);
  const toast = useAppStore((s) => s.toast);

  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setCameraMode = useAppStore((s) => s.setCameraMode);
  const toggleCameraMode = useAppStore((s) => s.toggleCameraMode);
  const setAltHintsActive = useAppStore((s) => s.setAltHintsActive);
  const setHoveredKey = useAppStore((s) => s.setHoveredKey);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);

  const transportMode = useEmulatorStore((s) => s.transportMode);
  const runtimeInfo = useEmulatorStore((s) => s.runtimeInfo);
  const backlight = useEmulatorStore((s) => s.backlight);
  const keypadLed = useEmulatorStore((s) => s.keypadLed);
  const vibrator = useEmulatorStore((s) => s.vibrator);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);
  const latestFrame = useEmulatorStore((s) => s.latestFrame);
  const pressedKeys = useEmulatorStore((s) => s.pressedKeys);
  const loadError = useEmulatorStore((s) => s.loadError);
  const sidecarConnected = useEmulatorStore((s) => s.sidecarConnected);
  const pingRttMs = useEmulatorStore((s) => s.pingRttMs);
  const keyLatencyMs = useEmulatorStore((s) => s.keyLatencyMs);
  const statsText = useEmulatorStore((s) => s.statsText);
  const logs = useEmulatorStore((s) => s.logs);
  const setLoadError = useEmulatorStore((s) => s.setLoadError);
  const setTransportMode = useEmulatorStore((s) => s.setTransportMode);

  const [benchmarkSpin, setBenchmarkSpin] = useState(false);
  const [metrics, setMetrics] = useState<SceneBenchmarkMetrics | null>(null);
  const metricsRef = useRef<SceneBenchmarkMetrics | null>(null);

  const session = useEmuSession({ isTauriEnv });
  const t = MESSAGES[locale];

  useKeyboardMapping({
    enabled: !wizardOpen && !settingsOpen,
    onKeyInteraction: session.handleKeyInteraction,
    onReleaseAllKeys: session.releaseAllPressedKeys,
    onAltHintsChange: setAltHintsActive,
    onToggleCamera: toggleCameraMode,
  });

  useP0AutoBench({
    isTauriEnv,
    runtimeInfo,
    manifest: session.manifest,
    metrics,
    metricsRef,
    setBenchmarkSpin,
    setQuality: (tier) => updatePrefs({ quality: tier }),
  });

  const handleMetrics = useCallback((m: SceneBenchmarkMetrics) => {
    metricsRef.current = m;
    setMetrics(m);
  }, []);

  const run5SecBenchmark = useCallback(async () => {
    setBenchmarkSpin(true);
    await sleep(5000);
    setBenchmarkSpin(false);
  }, []);

  const hoverLabel =
    hoveredKey && hoveredKey in I518_KEY_LABELS
      ? `${t.hoverKeyPrefix}: ${locale === 'zh-CN' ? I518_KEY_LABELS[hoveredKey as I518SemanticKey].zh : I518_KEY_LABELS[hoveredKey as I518SemanticKey].en} (${I518_KEY_LABELS[hoveredKey as I518SemanticKey].hint})`
      : t.keypadHelp;

  return (
    <div className="app-shell" onPointerDown={session.unlockAudio}>
      <div className="viewport-pane">
        {session.manifest ? (
          <PhoneBenchScene
            glbUrl={GLB_URL}
            manifest={session.manifest}
            variant={variant}
            quality={quality}
            renderOptions={renderOptions}
            backlight={backlight}
            keypadLed={keypadLed}
            vibrator={vibrator}
            screenPowered={sidecarBooted}
            lightingPreset={lightingPreset}
            cameraMode={cameraMode}
            cameraPreset={cameraPreset}
            cameraViewNonce={cameraViewNonce}
            showKeyHints={altHintsActive}
            latestFrame={latestFrame}
            activePressedKeys={pressedKeys}
            onKeyInteraction={session.handleKeyInteraction}
            onCameraModeChange={setCameraMode}
            onHoveredKeyChange={setHoveredKey}
            onMetrics={handleMetrics}
            onFrameRendered={session.handleFrameRendered}
            onLoadError={(err) => setLoadError(err.message)}
            benchmarkSpin={benchmarkSpin}
          />
        ) : null}

        <TopControlBar
          onPowerOrBoot={() => void session.handleBootActiveFirmware()}
          onRunControl={session.handleRunControl}
          onSetSpeed={session.handleSetSpeed}
          onScreenshot={session.handleRequestScreenshot}
        />

        <BootProgressBadge
          onRestartAfterCrash={() => void session.handleRestartSidecar()}
          onOpenWizard={() => setWizardOpen(true)}
        />

        <div className="hud-hint">{hoverLabel}</div>

        {toast && <div className={`toast-pill toast-pill--${toast.tone}`}>{toast.text}</div>}
      </div>

      {diagnosticsOpen && (
        <DiagnosticsPanel
          locale={locale}
          t={t}
          loadError={loadError}
          variant={variant}
          quality={quality}
          benchmarkSpin={benchmarkSpin}
          runtimeInfo={runtimeInfo}
          metrics={metrics}
          keyLatencyMs={keyLatencyMs}
          isTauriEnv={isTauriEnv}
          transportMode={transportMode}
          sidecarConnected={sidecarConnected}
          sidecarBooted={sidecarBooted}
          pingRttMs={pingRttMs}
          statsText={statsText}
          logs={logs}
          onToggleLocale={() => updatePrefs({ locale: locale === 'zh-CN' ? 'en-US' : 'zh-CN' })}
          onVariantChange={(v) => updatePrefs({ variant: v })}
          onQualityChange={(q) => updatePrefs({ quality: q })}
          onRunBench={() => void run5SecBenchmark()}
          onTransportModeChange={setTransportMode}
          onConnectSidecar={session.handleConnectSidecar}
          onPing={session.handlePing}
          onRestartSidecar={session.handleRestartSidecar}
          onStopSidecar={session.handleStopSidecar}
          onBootDefault={session.handleBootActiveFirmware}
          onPickFirmwareAndBoot={session.handlePickFirmwareAndBoot}
          onRunControl={session.handleRunControl}
        />
      )}

      <FirmwareWizardModal
        isTauriEnv={isTauriEnv}
        onRefreshProfiles={session.refreshFirmwareProfiles}
        onBootFirmware={session.bootFirmwareDir}
      />

      <SettingsModal />
    </div>
  );
}
