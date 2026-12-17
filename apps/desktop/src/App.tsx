import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I518_KEY_LABELS, type I518SemanticKey, resolveKeymap } from '@bbk-cappuccino/device-i518';
import { type GpuPowerPreference, PhoneBenchScene, type SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import {
  GlassCard,
  GlassToast,
  GlassToastAction,
  GlassToastDescription,
  GlassToaster,
  GlassToastTitle,
  refreshGlassBackdrops,
  toast as showGlassToast,
} from '@bbk-cappuccino/ui';

// Why: 设置窗口及其专属图标按需加载，避免首屏 3D 场景初始化阶段提前拉取设置模块与设置图标分包。
const LazySettingsModal = lazy(() =>
  import('@/components/SettingsModal').then((mod) => ({ default: mod.SettingsModal })),
);
import { NativeTooltipHost } from '@/components/NativeTooltipHost';
import { TopControlBar } from '@/components/TopControlBar';
import { useEmuSession } from '@/hooks/useEmuSession';
import { useGamepadMapping } from '@/hooks/useGamepadMapping';
import { useKeyboardMapping } from '@/hooks/useKeyboardMapping';
import { useNativeAppGuard } from '@/hooks/useNativeAppGuard';
import { useP0AutoBench } from '@/hooks/useP0AutoBench';
import { useThemeSync } from '@/hooks/useThemeSync';
import { MESSAGES } from '@/i18n';
import { publishSceneMetrics, subscribeEmuFrames } from '@/stores/frameChannel';
import { useAppStore, useResolvedLocale } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import { sleep } from '@/utils/timing';

const I518_GLB_URL = '/assets/i518/i518.optimized.glb';
const PERF_TOAST_ID = 'perf-low-fps';
const LOAD_ERROR_TOAST_ID = 'asset-load-error';
const CRASH_TOAST_ID = 'emulator-crashed';
const RUNTIME_ERROR_TOAST_ID = 'emulator-runtime-error';

/** BBK i518 桌面壳主应用视图 */
export function App() {
  const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  const locale = useResolvedLocale();
  const variant = useAppStore((s) => s.variant);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const cameraMode = useAppStore((s) => s.cameraMode);
  const sceneMode = useAppStore((s) => s.sceneMode);
  const cameraPreset = useAppStore((s) => s.cameraPreset);
  const cameraViewNonce = useAppStore((s) => s.cameraViewNonce);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const studioBackdrop = useAppStore((s) => s.studioBackdrop);
  const showHudHint = useAppStore((s) => s.showHudHint);
  const keymapPreset = useAppStore((s) => s.keymapPreset);
  const customKeymap = useAppStore((s) => s.customKeymap);
  const perfWarningFps = useAppStore((s) => s.perfWarningFps);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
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
  const openSettings = useAppStore((s) => s.openSettings);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const phase = useEmulatorStore((s) => s.phase);
  const runtimeInfo = useEmulatorStore((s) => s.runtimeInfo);
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);
  const backlight = useEmulatorStore((s) => s.backlight);
  const keypadLed = useEmulatorStore((s) => s.keypadLed);
  const vibrator = useEmulatorStore((s) => s.vibrator);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);
  const pressedKeys = useEmulatorStore((s) => s.pressedKeys);
  const loadError = useEmulatorStore((s) => s.loadError);
  const crashDetail = useEmulatorStore((s) => s.crashDetail);
  const lastError = useEmulatorStore((s) => s.lastError);
  const setLoadError = useEmulatorStore((s) => s.setLoadError);
  const setLastError = useEmulatorStore((s) => s.setLastError);

  const [benchmarkSpin, setBenchmarkSpin] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(settingsOpen);
  if (settingsOpen && !settingsMounted) {
    setSettingsMounted(true);
  }
  const metricsRef = useRef<SceneBenchmarkMetrics | null>(null);
  const glassBackdropTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (glassBackdropTimerRef.current !== null) {
        window.clearTimeout(glassBackdropTimerRef.current);
      }
    };
  }, []);

  // Why: Liquid Glass 内部背景快照有 120ms 最小采样间隔；即时触发 + 140ms 尾部补刷可保证首帧加载或停稳后必定采到最新 3D 镜像。
  const handleSceneBackdropUpdated = useCallback(() => {
    refreshGlassBackdrops();
    if (glassBackdropTimerRef.current !== null) {
      window.clearTimeout(glassBackdropTimerRef.current);
    }
    glassBackdropTimerRef.current = window.setTimeout(() => {
      glassBackdropTimerRef.current = null;
      refreshGlassBackdrops();
    }, 140);
  }, []);

  const session = useEmuSession({ isTauriEnv });
  const resolvedTheme = useThemeSync(isTauriEnv);
  const t = MESSAGES[locale];

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const resolvedCodeMap = useMemo(() => resolveKeymap(keymapPreset, customKeymap), [keymapPreset, customKeymap]);
  const inputEnabled = !settingsOpen;
  const previousToast = useRef<typeof toast>(null);
  useEffect(() => {
    if (toast && previousToast.current !== toast) showGlassToast(toast.text);
    previousToast.current = toast;
  }, [toast]);

  // Why: 3D 低帧率告警统一走官方单行左右 Toast（无左侧图标，点击跳转设置页，右侧按钮为“忽略”）。
  useEffect(() => {
    if (perfWarningFps === null) {
      showGlassToast.dismiss(PERF_TOAST_ID);
      return;
    }
    showGlassToast(t.perfWarningTitle, {
      id: PERF_TOAST_ID,
      description: t.perfWarningDesc,
      duration: Infinity,
      data: { kind: 'perf' },
      action: {
        label: t.perfDismiss,
        onAction: () => setPerfWarningFps(null),
      },
      onDismiss: () => setPerfWarningFps(null),
    });
  }, [perfWarningFps, t.perfWarningTitle, t.perfWarningDesc, t.perfDismiss, setPerfWarningFps]);

  // Why: 将 3D 资产加载失败、内核异常退出与运行错误统一收口到右下角 Toast，保持视口左上角干净。
  useEffect(() => {
    if (!loadError) {
      showGlassToast.dismiss(LOAD_ERROR_TOAST_ID);
      return;
    }
    showGlassToast(t.loadErrorTitle, {
      id: LOAD_ERROR_TOAST_ID,
      description: loadError,
      duration: Infinity,
      action: {
        label: t.perfDismiss,
        onAction: () => setLoadError(null),
      },
      onDismiss: () => setLoadError(null),
    });
  }, [loadError, t.loadErrorTitle, t.perfDismiss, setLoadError]);

  const { handleRestartSidecar } = session;

  useEffect(() => {
    if (phase !== 'crashed') {
      showGlassToast.dismiss(CRASH_TOAST_ID);
      return;
    }
    showGlassToast(t.crashTitle, {
      id: CRASH_TOAST_ID,
      description: crashDetail ?? lastError ?? t.crashFallbackDesc,
      duration: Infinity,
      action: {
        label: t.crashRestart,
        onAction: () => void handleRestartSidecar(),
      },
    });
  }, [phase, crashDetail, lastError, t.crashTitle, t.crashFallbackDesc, t.crashRestart, handleRestartSidecar]);

  useEffect(() => {
    if (phase !== 'error' || !lastError) {
      showGlassToast.dismiss(RUNTIME_ERROR_TOAST_ID);
      return;
    }
    showGlassToast(t.phaseError, {
      id: RUNTIME_ERROR_TOAST_ID,
      description: lastError,
      duration: Infinity,
      action: {
        label: t.firmwareBtn,
        onAction: () => {
          setLastError(null);
          openSettings('firmware');
        },
      },
      onDismiss: () => setLastError(null),
    });
  }, [phase, lastError, t.phaseError, t.firmwareBtn, setLastError, openSettings]);

  const handleToggleSettings = useCallback(() => {
    if (settingsOpen) {
      setSettingsOpen(false);
    } else {
      openSettings();
    }
  }, [settingsOpen, setSettingsOpen, openSettings]);

  const handleFocusSettingsSearch = useCallback(() => {
    const input = document.getElementById('settings-search-input') as HTMLInputElement | null;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  useNativeAppGuard({
    isTauriEnv,
    settingsOpen,
    onToggleSettings: handleToggleSettings,
    onFocusSettingsSearch: handleFocusSettingsSearch,
  });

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
    metricsRef,
    setBenchmarkSpin,
    setQuality: (tier) => updatePrefs({ quality: tier }),
  });

  const handleMetrics = useCallback((m: SceneBenchmarkMetrics) => {
    metricsRef.current = m;
    publishSceneMetrics(m);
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

  const hoverLabel =
    hoveredKey && hoveredKey in I518_KEY_LABELS
      ? `${t.hoverKeyPrefix}: ${locale === 'zh-CN' ? I518_KEY_LABELS[hoveredKey as I518SemanticKey].zh : I518_KEY_LABELS[hoveredKey as I518SemanticKey].en} (${I518_KEY_LABELS[hoveredKey as I518SemanticKey].hint})`
      : t.keypadHelp;

  // Why: 性能预警提示与画质/显卡调整直接相关，点击后直达统一设置页的「显示」页签而非默认页签。
  const openSettingsFromPerfToast = () => {
    setPerfWarningFps(null);
    showGlassToast.dismiss(PERF_TOAST_ID);
    openSettings('display');
  };

  return (
    <div className="app-shell" onPointerDown={session.unlockAudio}>
      <div className="macos-titlebar-drag-region" data-tauri-drag-region="" aria-hidden="true" />
      <div className="viewport-pane" data-lighting={lightingPreset} data-theme={resolvedTheme}>
        {session.manifest ? (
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
            theme={resolvedTheme}
            cameraMode={cameraMode}
            sceneMode={sceneMode}
            gpuPowerPreference={gpuPowerPreference}
            locale={locale}
            cameraPreset={cameraPreset}
            cameraViewNonce={cameraViewNonce}
            showKeyHints={altHintsActive}
            subscribeFrames={subscribeEmuFrames}
            activePressedKeys={pressedKeys}
            onKeyInteraction={session.handleKeyInteraction}
            onCameraModeChange={setCameraMode}
            onSceneModeChange={(mode) => dispatchScene({ type: 'SYNC_MODE', mode })}
            onPerfDegrade={(fps) => setPerfWarningFps(fps)}
            onHoveredKeyChange={setHoveredKey}
            onMetrics={handleMetrics}
            onFrameRendered={session.handleFrameRendered}
            onBackdropUpdated={handleSceneBackdropUpdated}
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

        {showHudHint ? (
          <div className="hud-hint-anchor">
            <GlassCard className="rounded-full px-3.5 py-1.5 text-xs font-medium">{hoverLabel}</GlassCard>
          </div>
        ) : null}
      </div>

      <GlassToaster
        gather={false}
        side="bottom"
        align="end"
        offset={16}
        className="w-[min(25rem,calc(100vw-2rem))]!"
        title={t.notificationsTitle}
        labels={{ less: t.notificationsLess, clear: t.notificationsClear }}
      >
        {(item) => {
          const data = item.data as { kind?: string } | undefined;
          if (data?.kind === 'perf') {
            return (
              <GlassToast
                icon={null}
                onClick={(event) => {
                  if ((event.target as Element).closest('button')) return;
                  openSettingsFromPerfToast();
                }}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
                  <GlassToastTitle />
                  <GlassToastDescription />
                </div>
                <GlassToastAction />
              </GlassToast>
            );
          }
          return (
            <GlassToast icon={null}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
                <GlassToastTitle />
                <GlassToastDescription />
              </div>
              <GlassToastAction />
            </GlassToast>
          );
        }}
      </GlassToaster>

      {settingsMounted && (
        <Suspense fallback={null}>
          <LazySettingsModal
            isTauriEnv={isTauriEnv}
            benchmarkSpin={benchmarkSpin}
            onRefreshGpuStatus={session.refreshGpuStatus}
            onRestartApp={session.handleRestartApp}
            onSetPowerEnv={session.handleSetPowerEnv}
            onBootFirmware={session.bootFirmwareDir}
            onToggleSd={() => session.handleToggleSd()}
            onPickSdDir={() => void session.handlePickSdDir()}
            onClearSdDir={() => session.handleClearSdDir()}
            onRunBench={() => void run5SecBenchmark()}
            onConnectSidecar={session.handleConnectSidecar}
            onPing={session.handlePing}
            onRestartSidecar={session.handleRestartSidecar}
            onStopSidecar={session.handleStopSidecar}
            onBootCurrentFirmware={session.handleBootActiveFirmware}
            onPickFirmwareAndBoot={session.handlePickFirmwareAndBoot}
            onRunControl={session.handleRunControl}
          />
        </Suspense>
      )}
      <NativeTooltipHost />
    </div>
  );
}
