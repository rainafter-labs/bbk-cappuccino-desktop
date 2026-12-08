import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I518_KEY_LABELS, type I518SemanticKey, resolveKeymap } from '@bbk-cappuccino/device-i518';
import {
  type DeskInteractiveState,
  getCurrentSystemTimeHours,
  type GpuPowerPreference,
  PhoneBenchScene,
  type SceneBenchmarkMetrics,
  type ScenePanelActions,
} from '@bbk-cappuccino/scene';
import { Button } from '@bbk-cappuccino/ui';
import { BootProgressBadge } from '@/components/BootProgressBadge';
import { Classic2DView } from '@/components/Classic2DView';
import { DiagnosticsPanel } from '@/components/DiagnosticsPanel';
import { FirmwareWizardModal } from '@/components/FirmwareWizardModal';
import { FlipFormOverlay } from '@/components/FlipFormOverlay';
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

const I518_GLB_URL = '/assets/i518/i518.optimized.glb';
const DESK_GLB_URL = '/assets/scene/desk-2009.optimized.glb';
const DESK_ASSET_BASE = '/assets/scene';

/** BBK i518 桌面壳主应用视图：2009 靠窗书桌 3D 场景、磨砂亚克力控制立牌、FLIP 2D 表单、Classic2D 零 WebGL 模式与多 GPU 支持 */
export function App() {
  const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  const locale = useAppStore((s) => s.locale);
  const variant = useAppStore((s) => s.variant);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const cameraMode = useAppStore((s) => s.cameraMode);
  const sceneMode = useAppStore((s) => s.sceneMode);
  const activePanelTab = useAppStore((s) => s.activePanelTab);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const cameraViewNonce = useAppStore((s) => s.cameraViewNonce);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const sceneTimeHours = useAppStore((s) => s.sceneTimeHours);
  const followSystemClock = useAppStore((s) => s.followSystemClock);
  const lampEnabled = useAppStore((s) => s.lampEnabled);
  const lampTiltDeg = useAppStore((s) => s.lampTiltDeg);
  const keymapPreset = useAppStore((s) => s.keymapPreset);
  const customKeymap = useAppStore((s) => s.customKeymap);
  const bootOptions = useAppStore((s) => s.bootOptions);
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
  const togglePanelMode = useAppStore((s) => s.togglePanelMode);
  const openForm2D = useAppStore((s) => s.openForm2D);
  const setFlipSourceRect = useAppStore((s) => s.setFlipSourceRect);
  const setLampTiltDeg = useAppStore((s) => s.setLampTiltDeg);
  const setPerfWarningFps = useAppStore((s) => s.setPerfWarningFps);
  const setAltHintsActive = useAppStore((s) => s.setAltHintsActive);
  const setHoveredKey = useAppStore((s) => s.setHoveredKey);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const transportMode = useEmulatorStore((s) => s.transportMode);
  const runtimeInfo = useEmulatorStore((s) => s.runtimeInfo);
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);
  const backlight = useEmulatorStore((s) => s.backlight);
  const keypadLed = useEmulatorStore((s) => s.keypadLed);
  const vibrator = useEmulatorStore((s) => s.vibrator);
  const phase = useEmulatorStore((s) => s.phase);
  const speed = useEmulatorStore((s) => s.speed);
  const batteryPct = useEmulatorStore((s) => s.batteryPct);
  const chargerConnected = useEmulatorStore((s) => s.chargerConnected);
  const headsetConnected = useEmulatorStore((s) => s.headsetConnected);
  const sdMounted = useEmulatorStore((s) => s.sdMounted);
  const sdImage = useEmulatorStore((s) => s.sdImage);
  const cameraActive = useEmulatorStore((s) => s.cameraActive);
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
  const [liveSystemHours, setLiveSystemHours] = useState(() => getCurrentSystemTimeHours());
  const metricsRef = useRef<SceneBenchmarkMetrics | null>(null);

  const session = useEmuSession({ isTauriEnv });
  const t = MESSAGES[locale];

  // 仅当启用“跟随系统时钟”时按分钟同步真实本地时间，不激活空闲无用定时器
  useEffect(() => {
    if (!followSystemClock) return;
    const initId = window.setTimeout(() => setLiveSystemHours(getCurrentSystemTimeHours()), 0);
    const id = window.setInterval(() => setLiveSystemHours(getCurrentSystemTimeHours()), 60_000);
    return () => {
      window.clearTimeout(initId);
      window.clearInterval(id);
    };
  }, [followSystemClock]);

  const effectiveSceneHours = followSystemClock ? liveSystemHours : sceneTimeHours;
  const resolvedCodeMap = useMemo(() => resolveKeymap(keymapPreset, customKeymap), [keymapPreset, customKeymap]);
  const inputEnabled = !wizardOpen && !settingsOpen && sceneMode !== 'form2d';

  useKeyboardMapping({
    enabled: inputEnabled,
    codeMap: resolvedCodeMap,
    sceneMode,
    onKeyInteraction: session.handleKeyInteraction,
    onReleaseAllKeys: session.releaseAllPressedKeys,
    onAltHintsChange: setAltHintsActive,
    onToggleCamera: toggleCameraMode,
    onTogglePanel: togglePanelMode,
    onClosePanel: () => dispatchScene({ type: 'CLOSE_PANEL' }),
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

  const deskInteractiveState: DeskInteractiveState = useMemo(
    () => ({
      sceneTimeHours: effectiveSceneHours,
      followSystemClock,
      lampEnabled,
      lampTiltDeg,
      chargerConnected,
      headsetConnected,
      batteryPct,
      sdMounted,
      sdImageLabel: sdImage ? (sdImage.split(/[/\\]/).pop() ?? sdImage) : null,
      cameraActive,
      phase,
      speed,
      sidecarBooted,
      enableNet: bootOptions.enableNet,
      virtualSim: bootOptions.virtualSim,
      variant,
      keymapPreset,
      gpuMultiAdapterCount: gpuStatus?.adapters.length ?? 1,
      gpuNeedsRestart: Boolean(gpuStatus?.needsRestart),
    }),
    [
      effectiveSceneHours,
      followSystemClock,
      lampEnabled,
      lampTiltDeg,
      chargerConnected,
      headsetConnected,
      batteryPct,
      sdMounted,
      sdImage,
      cameraActive,
      phase,
      speed,
      sidecarBooted,
      bootOptions.enableNet,
      bootOptions.virtualSim,
      variant,
      keymapPreset,
      gpuStatus,
    ],
  );

  const panelActions: ScenePanelActions = useMemo(
    () => ({
      onPowerOrBoot: () => void session.handleBootActiveFirmware(),
      onRunControl: session.handleRunControl,
      onSetSpeed: session.handleSetSpeed,
      onScreenshot: session.handleRequestScreenshot,
      onSetPowerEnv: session.handleSetPowerEnv,
      onToggleSd: session.handleToggleSd,
      onPickSdImage: () => void session.handlePickSdImage(),
      onTimeChange: (hours) => updatePrefs({ sceneTimeHours: hours, followSystemClock: false }),
      onFollowSystemClockChange: (follow) => updatePrefs({ followSystemClock: follow }),
      onLampToggle: () => updatePrefs({ lampEnabled: !useAppStore.getState().lampEnabled }),
      onLampTiltChange: setLampTiltDeg,
      onVariantChange: (v) => updatePrefs({ variant: v }),
      onQualityChange: (q) => updatePrefs({ quality: q }),
      onToggleBootFlag: (key, val) =>
        updatePrefs({ bootOptions: { ...useAppStore.getState().bootOptions, [key]: val } }),
      onOpenForm2D: (section) => openForm2D(section),
      onSelectPanelTab: (tab) => dispatchScene({ type: 'OPEN_PANEL', tab }),
      onExitPanel: () => dispatchScene({ type: 'CLOSE_PANEL' }),
    }),
    [session, updatePrefs, setLampTiltDeg, openForm2D, dispatchScene],
  );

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
      : sceneMode === 'desk'
        ? t.keypadHelpDesk
        : sceneMode === 'panel'
          ? t.keypadHelpPanel
          : t.keypadHelp;

  return (
    <div className="app-shell" onPointerDown={session.unlockAudio}>
      <div className="viewport-pane">
        {isClassic2D ? (
          <Classic2DView
            onKeyInteraction={session.handleKeyInteraction}
            onExit2D={() => dispatchScene({ type: 'EXIT_CLASSIC_2D', target: 'desk' })}
          />
        ) : session.manifest ? (
          <PhoneBenchScene
            glbUrl={I518_GLB_URL}
            deskGlbUrl={DESK_GLB_URL}
            deskAssetBaseUrl={DESK_ASSET_BASE}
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
            sceneMode={sceneMode}
            sceneTimeHours={effectiveSceneHours}
            lampEnabled={lampEnabled}
            lampTiltDeg={lampTiltDeg}
            gpuPowerPreference={gpuPowerPreference}
            activePanelTab={activePanelTab}
            deskState={deskInteractiveState}
            panelActions={panelActions}
            locale={locale}
            cameraPreset={cameraPreset}
            cameraViewNonce={cameraViewNonce}
            showKeyHints={altHintsActive}
            latestFrame={latestFrame}
            activePressedKeys={pressedKeys}
            onKeyInteraction={session.handleKeyInteraction}
            onCameraModeChange={setCameraMode}
            onSceneModeChange={(mode) => dispatchScene({ type: 'SYNC_MODE', mode })}
            onPhoneClickInDesk={() => dispatchScene({ type: 'PICK_UP_PHONE' })}
            onDeskDoubleClick={() => dispatchScene({ type: 'PUT_DOWN_PHONE' })}
            onPanelScreenRect={setFlipSourceRect}
            onPerfDegrade={(fps) => setPerfWarningFps(fps)}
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

        {perfWarningFps !== null && !isClassic2D && (
          <div className="perf-banner">
            <span>
              {t.perfWarningLowFps} ({perfWarningFps} FPS)
            </span>
            <Button size="sm" onClick={() => updatePrefs({ quality: 'low' })}>
              {t.perfSwitchLow}
            </Button>
            <Button size="sm" onClick={() => updatePrefs({ quality: 'classic2d' })}>
              {t.perfSwitch2d}
            </Button>
            {hasUnusedDiscreteGpu && (
              <Button size="sm" variant="primary" onClick={() => setSettingsOpen(true)}>
                {t.perfSwitchDgpu}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setPerfWarningFps(null)}>
              {t.perfDismiss}
            </Button>
          </div>
        )}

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

      <FlipFormOverlay onRefreshGpuStatus={session.refreshGpuStatus} onRestartApp={session.handleRestartApp} />

      <FirmwareWizardModal
        isTauriEnv={isTauriEnv}
        onRefreshProfiles={session.refreshFirmwareProfiles}
        onBootFirmware={session.bootFirmwareDir}
      />

      <SettingsModal onRefreshGpuStatus={session.refreshGpuStatus} onRestartApp={session.handleRestartApp} />
    </div>
  );
}
