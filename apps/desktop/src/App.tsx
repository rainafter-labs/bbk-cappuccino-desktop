import { useCallback, useRef, useState } from 'react';
import type { I518Variant } from '@bbk-cappuccino/device-i518';
import { PhoneBenchScene, type QualityTier, type SceneBenchmarkMetrics } from '@bbk-cappuccino/scene';
import { DiagnosticsPanel } from '@/components/DiagnosticsPanel';
import { useEmuSession } from '@/hooks/useEmuSession';
import { useKeyboardMapping } from '@/hooks/useKeyboardMapping';
import { useP0AutoBench } from '@/hooks/useP0AutoBench';
import { type Locale, MESSAGES } from '@/i18n';
import type { TransportMode } from '@/types';
import { sleep } from '@/utils/timing';

const GLB_URL = '/assets/i518/i518.optimized.glb';

/** BBK i518 桌面壳主应用视图，组合 3D 视口、会话状态 Hooks 与右侧诊断面板 */
export function App() {
  const isTauriEnv = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  const [locale, setLocale] = useState<Locale>('zh-CN');
  const t = MESSAGES[locale];

  const [panelOpen, setPanelOpen] = useState(true);
  const [variant, setVariant] = useState<I518Variant>('White');
  const [quality, setQuality] = useState<QualityTier>('high');
  const [transportMode, setTransportMode] = useState<TransportMode>(isTauriEnv ? 'tauri' : 'mock');
  const [benchmarkSpin, setBenchmarkSpin] = useState(false);
  const [metrics, setMetrics] = useState<SceneBenchmarkMetrics | null>(null);

  const metricsRef = useRef<SceneBenchmarkMetrics | null>(null);

  const session = useEmuSession({ isTauriEnv, transportMode });

  useKeyboardMapping(session.handleKeyInteraction, session.releaseAllPressedKeys);

  useP0AutoBench({
    isTauriEnv,
    runtimeInfo: session.runtimeInfo,
    manifest: session.manifest,
    metrics,
    metricsRef,
    setPanelOpen,
    setBenchmarkSpin,
    setQuality,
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

  return (
    <div className="app-shell">
      <div className="viewport-pane">
        {session.manifest ? (
          <PhoneBenchScene
            glbUrl={GLB_URL}
            manifest={session.manifest}
            variant={variant}
            quality={quality}
            backlight={session.backlight}
            latestFrame={session.latestFrame}
            activePressedKeys={session.pressedKeys}
            onKeyInteraction={session.handleKeyInteraction}
            onMetrics={handleMetrics}
            onFrameRendered={session.handleFrameRendered}
            onLoadError={(err) => session.setLoadError(err.message)}
            benchmarkSpin={benchmarkSpin}
          />
        ) : null}
        <div className="hud-hint">{t.keypadHelp}</div>
        <button className="sidebar-toggle" type="button" onClick={() => setPanelOpen((o) => !o)}>
          {panelOpen ? t.collapse : t.expand}
        </button>
      </div>

      {panelOpen && (
        <DiagnosticsPanel
          locale={locale}
          t={t}
          loadError={session.loadError}
          variant={variant}
          quality={quality}
          benchmarkSpin={benchmarkSpin}
          runtimeInfo={session.runtimeInfo}
          metrics={metrics}
          keyLatencyMs={session.keyLatencyMs}
          isTauriEnv={isTauriEnv}
          transportMode={transportMode}
          sidecarConnected={session.sidecarConnected}
          sidecarBooted={session.sidecarBooted}
          pingRttMs={session.pingRttMs}
          statsText={session.statsText}
          logs={session.logs}
          onToggleLocale={() => setLocale((l) => (l === 'zh-CN' ? 'en-US' : 'zh-CN'))}
          onVariantChange={setVariant}
          onQualityChange={setQuality}
          onRunBench={() => void run5SecBenchmark()}
          onTransportModeChange={setTransportMode}
          onConnectSidecar={session.handleConnectSidecar}
          onPing={session.handlePing}
          onRestartSidecar={session.handleRestartSidecar}
          onStopSidecar={session.handleStopSidecar}
          onBootDefault={session.handleBootDefault}
          onPickFirmwareAndBoot={session.handlePickFirmwareAndBoot}
          onRunControl={session.handleRunControl}
        />
      )}
    </div>
  );
}
