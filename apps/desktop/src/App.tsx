import { useEffect, useCallback, useMemo, useRef, useState } from 'react';
import { I518_KEY_LABELS, type I518SemanticKey, resolveKeymap } from '@bbk-cappuccino/device-i518';
import { type GpuPowerPreference, PhoneBenchScene, type SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { Action, GlassToaster, toast as showGlassToast } from '@bbk-cappuccino/ui';
import { BootProgressBadge } from '@/components/BootProgressBadge';
import { Classic2DView } from '@/components/Classic2DView';
import { DiagnosticsPanel } from '@/components/DiagnosticsPanel';
import { FirmwareWizardModal } from '@/components/FirmwareWizardModal';
import { SettingsModal } from '@/components/SettingsModal';
import { TopControlBar } from '@/components/TopControlBar';
import { useEmuSession } from '@/hooks/useEmuSession';
import { useGamepadMapping } from '@/hooks/useGamepadMapping';
import { useKeyboardMapping } from '@/hooks/useKeyboardMapping';
import { useP0AutoBench } from '@/hooks/useP0AutoBench';
import { MESSAGES } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import { sleep } from '@/utils/timing';

const TOAST_TYPES = { info: 'info', ok: 'success', warn: 'warning', danger: 'error' } as const;
const I518_GLB_URL = '/assets/i518/i518.optimized.glb';

/** BBK i518 桌面壳主应用视图：Blender 同源高级棚拍 3D 场景、菜单外设控制、Classic2D 零 WebGL 模式与多 GPU 支持 */
export function App({ glassRendering = true }: { glassRendering?: boolean }) {
  const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const cameraMode = useAppStore((s) => s.cameraMode);
  const sceneMode = useAppStore((s) => s.sceneMode);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const cameraViewNonce = useAppStore((s) => s.cameraViewNonce);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const studioBackdrop = useAppStore((s) => s.studioBackdrop);
  const keymapPreset = useAppStore((s) => s.keymapPreset);
  const customKeymap = useAppStore((s) => s.customKeymap);
  const perfWarningFps = useAppStore((s) => s.perfWarningFps);
  const wizardOpen = useAppStore((s) => s.wizardOpen);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const diagnosticsOpen = useAppStore((s) => s.diagnosticsOpen);
  const altHintsActive = useAppStore((s) => s.altHintsActive);
  const hoveredKey = useAppStore((s) => s.hoveredKey);
  const toast = useAppStore((s) => s.toast);

  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const setCameraMode = useAppStore((s) => s.setCameraMode);
  const dispatchScene = useAppStore((s) => s.dispatchScene);
  const toggleCameraMode = useAppStore((s) => s.toggleCameraMode);
  const setPerfWarningFps = useAppStore((s) => s.setPerfWarningFps);
  const setAltHintsActive = useAppStore((s) => s.setAltHintsActive);
  const setHoveredKey = useAppStore((s) => s.setHoveredKey);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setDiagnosticsOpen = useAppStore((s) => s.setDiagnosticsOpen);

  const transportMode = useEmulatorStore((s) => s.transportMode);
  const runtimeInfo = useEmulatorStore((s) => s.runtimeInfo);
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);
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

  const resolvedCodeMap = useMemo(() => resolveKeymap(keymapPreset, customKeymap), [keymapPreset, customKeymap]);
  const inputEnabled = !wizardOpen && !settingsOpen;
  const previousToast = useRef<typeof toast>(null);
  useEffect(() => {
    if (toast && previousToast.current !== toast) showGlassToast(toast.text, { type: TOAST_TYPES[toast.tone] });
    previousToast.current = toast;
  }, [toast]);

  useKeyboardMapping({
    enabled: inputEnabled,
    codeMap: resolvedCodeMap,
    onKeyInteraction: session.handleKeyInteraction,
    onReleaseAllKeys: session.releaseAllPressedKeys,
    onAltHintsChange: setAltHintsActive,
    onToggleCamera: toggleCameraMode,
  });

  useGamepadMapping({
    enabled: inputEnabled,
    onKeyInteraction: session.handleKeyInteraction,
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

  const gpuPowerPreference: GpuPowerPreference =
    gpuStatus?.powerPreference === 'low-power' || gpuStatus?.powerPreference === 'high-performance'
      ? gpuStatus.powerPreference
      : 'default';

  const isClassic2D = quality === 'classic2d' || sceneMode === 'classic2d';
  const hasUnusedDiscreteGpu = Boolean(
    gpuStatus &&
    gpuStatus.adapters.length > 1 &&
    gpuStatus.powerPreference !== 'high-performance' &&
    gpuStatus.adapters.some((a) => a.kind === 'discrete'),
  );

  const hoverLabel =
    hoveredKey && hoveredKey in I518_KEY_LABELS
      ? `${t.hoverKeyPrefix}: ${locale === 'zh-CN' ? I518_KEY_LABELS[hoveredKey as I518SemanticKey].zh : I518_KEY_LABELS[hoveredKey as I518SemanticKey].en} (${I518_KEY_LABELS[hoveredKey as I518SemanticKey].hint})`
      : t.keypadHelp;

  return (
    <div className="app-shell" onPointerDown={session.unlockAudio}>
      <div className="viewport-pane">
        {isClassic2D ? (
          <Classic2DView onKeyInteraction={session.handleKeyInteraction} />
        ) : session.manifest ? (
          <PhoneBenchScene
            glbUrl={I518_GLB_URL}
            manifest={session.manifest}
            variant={variant}
            quality={quality}
            renderOptions={renderOptions}
            backlight={backlight}
            keypadLed={keypadLed}
            vibrator={vibrator}
            screenPowered={sidecarBooted}
            lightingPreset={lightingPreset}
            studioBackdrop={studioBackdrop}
            cameraMode={cameraMode}
            sceneMode={sceneMode}
            gpuPowerPreference={gpuPowerPreference}
            locale={locale}
            cameraPreset={cameraPreset}
            cameraViewNonce={cameraViewNonce}
            showKeyHints={altHintsActive}
            latestFrame={latestFrame}
            activePressedKeys={pressedKeys}
            onKeyInteraction={session.handleKeyInteraction}
            onCameraModeChange={setCameraMode}
            onSceneModeChange={(mode) => dispatchScene({ type: 'SYNC_MODE', mode })}
            onPerfDegrade={(fps) => setPerfWarningFps(fps)}
            onHoveredKeyChange={setHoveredKey}
            onMetrics={handleMetrics}
            onFrameRendered={session.handleFrameRendered}
            onLoadError={(err) => setLoadError(err.message)}
            benchmarkSpin={benchmarkSpin}
          />
        ) : null}

        <TopControlBar
          key={`toolbar-${glassRendering}`}
          onPowerOrBoot={() => void session.handleBootActiveFirmware()}
          onRunControl={session.handleRunControl}
          onSetSpeed={session.handleSetSpeed}
          onScreenshot={session.handleRequestScreenshot}
        />

        <BootProgressBadge
          key={`boot-status-${glassRendering}`}
          onRestartAfterCrash={() => void session.handleRestartSidecar()}
          onOpenWizard={() => setWizardOpen(true)}
        />

        {perfWarningFps !== null && !isClassic2D && (
          <div className="perf-banner">
            <span>
              {t.perfWarningLowFps} ({perfWarningFps} FPS)
            </span>
            <Action size="sm" onClick={() => updatePrefs({ quality: 'low' })}>
              {t.perfSwitchLow}
            </Action>
            <Action size="sm" onClick={() => updatePrefs({ quality: 'classic2d' })}>
              {t.perfSwitch2d}
            </Action>
            {hasUnusedDiscreteGpu && (
              <Action size="sm" emphasis="primary" onClick={() => setSettingsOpen(true)}>
                {t.perfSwitchDgpu}
              </Action>
            )}
            <Action size="sm" onClick={() => setPerfWarningFps(null)}>
              {t.perfDismiss}
            </Action>
          </div>
        )}

        <div className="hud-hint">{isClassic2D ? t.classic2dSubtitle : hoverLabel}</div>
      </div>

      {diagnosticsOpen && (
        <DiagnosticsPanel
          key={`diagnostics-${glassRendering}`}
          onClose={() => setDiagnosticsOpen(false)}
          onSetPowerEnv={session.handleSetPowerEnv}
          onToggleSd={() => session.handleToggleSd()}
          onPickSdImage={() => void session.handlePickSdImage()}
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
        glassRendering={glassRendering}
        isTauriEnv={isTauriEnv}
        onRefreshProfiles={session.refreshFirmwareProfiles}
        onBootFirmware={session.bootFirmwareDir}
      />

      <GlassToaster key={`toaster-${glassRendering}`} gather={false} side="top" align="end" offset={70} />
      <SettingsModal
        glassRendering={glassRendering}
        onRefreshGpuStatus={session.refreshGpuStatus}
        onRestartApp={session.handleRestartApp}
      />
    </div>
  );
}
