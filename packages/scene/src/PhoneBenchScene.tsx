import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type RootState, useStore } from '@react-three/fiber';
import { PhoneCameraRig } from '@/camera/PhoneCameraRig';
import { LoadedPhoneContainer } from '@/components/LoadedPhoneContainer';
import { ScenePostPipeline } from '@/components/ScenePostPipeline';
import { type DeskAnchors, DeskEnvironmentScene } from '@/environment/DeskEnvironmentScene';
import { DeskLightingRig } from '@/environment/DeskLightingRig';
import { evaluateTimeLighting, TIME_OF_DAY_PRESETS } from '@/environment/timeLighting';
import { VolumetricSunbeams } from '@/environment/VolumetricSunbeams';
import {
  installAgxMediumHighContrastToneMapping,
  installSmoothPcfShadowPatch,
  installZeroLodTransmissionPatch,
} from '@/materials/agxToneMapping';
import { buildStudioEnvironmentMap, type QualityTier } from '@/materials/i518Materials';
import { AdaptiveQualityMonitor } from '@/metrics/AdaptiveQualityMonitor';
import { AcrylicControlStand } from '@/panel/AcrylicControlStand';
import { getDefaultRenderOptions, hasOffscreenPostPipeline, resolveEffectiveDpr } from '@/renderOptions';
import type { DeskInteractiveState, LightingPreset, PhoneBenchSceneProps, SceneMode, ScenePanelActions } from '@/types';

const NOOP = () => {};

function StudioFallbackLights({
  quality,
  lightingPreset,
  agxOutput,
}: {
  quality: QualityTier;
  lightingPreset: LightingPreset;
  agxOutput: boolean;
}) {
  const store = useStore();
  const keyLightRef = useRef<THREE.DirectionalLight>(null);
  const isWarm = lightingPreset === 'warm';
  const castShadow = quality !== 'low';

  useEffect(() => {
    const { gl, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    invalidate();
  }, [agxOutput, store]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const envMap = buildStudioEnvironmentMap(gl);
    scene.environment = envMap;
    scene.environmentIntensity = 0.78;
    invalidate();
    return () => {
      if (scene.environment === envMap) scene.environment = null;
      envMap.dispose();
    };
  }, [store]);

  return (
    <>
      <color attach="background" args={[isWarm ? '#1b1613' : '#151821']} />
      <ambientLight intensity={isWarm ? 0.13 : 0.14} color={isWarm ? '#ffebd6' : '#ffffff'} />
      <directionalLight
        ref={keyLightRef}
        position={isWarm ? [-0.2, 0.48, 0.48] : [-0.22, 0.52, 0.5]}
        intensity={isWarm ? 2.75 : 2.65}
        color={isWarm ? '#ffddb8' : '#fff8ee'}
        castShadow={castShadow}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={0.12}
        shadow-camera-far={2.0}
        shadow-camera-left={-0.09}
        shadow-camera-right={0.09}
        shadow-camera-top={0.09}
        shadow-camera-bottom={-0.09}
        shadow-bias={-0.00004}
        shadow-normalBias={0.00014}
      />
      <directionalLight position={[0.35, 0.25, 0.35]} intensity={0.42} color="#dce8ff" />
      <directionalLight position={[0.0, 0.35, -0.5]} intensity={0.75} color="#dbe8ff" />
    </>
  );
}

/**
 * 2009 靠窗书桌 + 可玩 BBK i518 机模 + 3D 磨砂亚克力控制立牌主渲染场景。
 * // Why: 默认启用按需重绘（`frameloop="demand"`）与 0 失真离屏后处理管线；支持无书桌纯机模回退以便单元测试与独立验证。
 */
export function PhoneBenchScene(props: PhoneBenchSceneProps) {
  const {
    glbUrl,
    manifest,
    variant,
    quality,
    renderOptions: explicitRenderOptions,
    backlight,
    keypadLed = 0,
    vibrator = false,
    screenPowered = true,
    lightingPreset = 'studio',
    cameraMode = 'desk',
    sceneMode,
    deskGlbUrl,
    deskAssetBaseUrl = '/assets/scene',
    sceneTimeHours = TIME_OF_DAY_PRESETS.afternoon,
    lampEnabled = true,
    lampTiltDeg = 0,
    gpuPowerPreference = 'default',
    activePanelTab = 'run',
    deskState,
    panelActions,
    locale = 'zh-CN',
    cameraPreset = 'inspect',
    cameraViewNonce = 0,
    showKeyHints = false,
    latestFrame,
    activePressedKeys,
    onKeyInteraction,
    onCameraModeChange,
    onSceneModeChange,
    onPhoneClickInDesk,
    onDeskDoubleClick,
    onPanelScreenRect,
    onPerfDegrade,
    onHoveredKeyChange,
    onMetrics,
    onFrameRendered,
    onLoadError,
    benchmarkSpin = false,
  } = props;

  const isHoveringKeyRef = useRef(false);
  const [pointerLockedByKey, setPointerLockedByKey] = useState(false);
  const [devicePixelRatio] = useState(() =>
    typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1,
  );
  const [anchors, setAnchors] = useState<DeskAnchors>({
    phoneAnchor: null,
    acrylicPanelAnchor: null,
    lampLightAnchor: null,
  });

  const renderOptions = explicitRenderOptions ?? getDefaultRenderOptions(quality);
  const hasDesk = Boolean(deskGlbUrl);
  const resolvedSceneMode: SceneMode = sceneMode ?? (cameraMode === 'classic2d' ? 'classic2d' : cameraMode);

  const effectiveDpr = resolveEffectiveDpr(quality, renderOptions.supersample, devicePixelRatio);
  const offscreenPost = hasOffscreenPostPipeline(renderOptions);
  const effectiveLighting = useMemo(
    () => evaluateTimeLighting(sceneTimeHours, lampEnabled),
    [sceneTimeHours, lampEnabled],
  );

  const fallbackDeskState: DeskInteractiveState = deskState ?? {
    sceneTimeHours,
    followSystemClock: false,
    lampEnabled,
    lampTiltDeg,
    chargerConnected: false,
    headsetConnected: false,
    batteryPct: 85,
    sdMounted: false,
    sdImageLabel: null,
    cameraActive: false,
    phase: 'idle',
    speed: 1,
    sidecarBooted: screenPowered,
    enableNet: false,
    virtualSim: true,
    variant,
    keymapPreset: 'default',
    gpuMultiAdapterCount: 1,
    gpuNeedsRestart: false,
  };

  const fallbackPanelActions: ScenePanelActions = panelActions ?? {
    onPowerOrBoot: NOOP,
    onRunControl: NOOP,
    onSetSpeed: NOOP,
    onScreenshot: NOOP,
    onSetPowerEnv: NOOP,
    onToggleSd: NOOP,
    onPickSdImage: NOOP,
    onTimeChange: NOOP,
    onFollowSystemClockChange: NOOP,
    onLampToggle: NOOP,
    onLampTiltChange: NOOP,
    onVariantChange: NOOP,
    onQualityChange: NOOP,
    onToggleBootFlag: NOOP,
    onOpenForm2D: NOOP,
    onSelectPanelTab: NOOP,
    onExitPanel: NOOP,
  };

  const handleGlCreated = (state: RootState) => {
    installAgxMediumHighContrastToneMapping();
    installSmoothPcfShadowPatch();
    installZeroLodTransmissionPatch();
    state.gl.toneMapping = renderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    state.gl.toneMappingExposure = 1.0;
    state.gl.outputColorSpace = THREE.SRGBColorSpace;
  };

  const handleAnchorsReady = useCallback((next: DeskAnchors) => {
    setAnchors(next);
  }, []);

  const handleEnterInspectByDrag = useCallback(() => {
    onCameraModeChange?.('inspect');
    onSceneModeChange?.('inspect');
  }, [onCameraModeChange, onSceneModeChange]);

  const handleDoubleClickToggle = useCallback(() => {
    if (resolvedSceneMode === 'inspect') {
      onCameraModeChange?.('use');
      onSceneModeChange?.('use');
    } else if (resolvedSceneMode === 'use') {
      if (hasDesk) {
        onDeskDoubleClick?.();
      } else {
        onCameraModeChange?.('inspect');
      }
    } else if (resolvedSceneMode === 'panel') {
      onDeskDoubleClick?.();
    }
  }, [resolvedSceneMode, hasDesk, onCameraModeChange, onSceneModeChange, onDeskDoubleClick]);

  return (
    <Canvas
      shadows={{ enabled: quality !== 'low', type: THREE.PCFShadowMap }}
      dpr={effectiveDpr}
      frameloop={benchmarkSpin || vibrator ? 'always' : 'demand'}
      camera={{
        position: hasDesk ? [0.02, 0.46, 0.8] : [0, 0.039, 0.258],
        fov: hasDesk ? 42 : 34,
        near: 0.015,
        far: 16,
      }}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: gpuPowerPreference,
        preserveDrawingBuffer: false,
        toneMapping: renderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping,
        toneMappingExposure: 1.0,
      }}
      onCreated={handleGlCreated}
    >
      {hasDesk ? (
        <DeskLightingRig
          quality={quality}
          sceneMode={resolvedSceneMode}
          sceneTimeHours={sceneTimeHours}
          lampEnabled={lampEnabled}
          screenPowered={screenPowered}
          backlight={backlight}
          agxOutput={renderOptions.agxOutput}
          lampLightAnchor={anchors.lampLightAnchor}
        />
      ) : (
        <StudioFallbackLights quality={quality} lightingPreset={lightingPreset} agxOutput={renderOptions.agxOutput} />
      )}

      {deskGlbUrl && (
        <DeskEnvironmentScene
          deskGlbUrl={deskGlbUrl}
          assetBaseUrl={deskAssetBaseUrl}
          sceneTimeHours={sceneTimeHours}
          lampEnabled={lampEnabled}
          lampTiltDeg={lampTiltDeg}
          chargerConnected={fallbackDeskState.chargerConnected}
          headsetConnected={fallbackDeskState.headsetConnected}
          cameraActive={fallbackDeskState.cameraActive}
          sceneMode={resolvedSceneMode}
          onAnchorsReady={handleAnchorsReady}
          onLampToggle={fallbackPanelActions.onLampToggle}
          onLampTiltChange={fallbackPanelActions.onLampTiltChange}
          onToggleCharger={() => fallbackPanelActions.onSetPowerEnv({ charger: !fallbackDeskState.chargerConnected })}
          onToggleHeadset={() => fallbackPanelActions.onSetPowerEnv({ headset: !fallbackDeskState.headsetConnected })}
          onSdCaseClick={(slot) => fallbackPanelActions.onToggleSd(slot)}
          onWebcamClick={() => {
            fallbackPanelActions.onSelectPanelTab('camera');
            onSceneModeChange?.('panel');
          }}
          onAcrylicStandClick={() => onSceneModeChange?.('panel')}
          onDeskDoubleClick={onDeskDoubleClick}
          onLoadError={onLoadError}
        />
      )}

      {hasDesk && (
        <VolumetricSunbeams
          quality={quality}
          opacity={effectiveLighting.sunbeamOpacity}
          sunColor={effectiveLighting.sunColor}
        />
      )}

      {hasDesk && (
        <AcrylicControlStand
          anchor={anchors.acrylicPanelAnchor}
          sceneMode={resolvedSceneMode}
          activeTab={activePanelTab}
          locale={locale}
          quality={quality}
          state={fallbackDeskState}
          actions={fallbackPanelActions}
          onPanelScreenRect={onPanelScreenRect}
        />
      )}

      <LoadedPhoneContainer
        glbUrl={glbUrl}
        manifest={manifest}
        hasDesk={hasDesk}
        resolvedSceneMode={resolvedSceneMode}
        variant={variant}
        quality={quality}
        backlight={backlight}
        keypadLed={keypadLed}
        vibrator={vibrator}
        screenPowered={screenPowered}
        showKeyHints={showKeyHints}
        latestFrame={latestFrame}
        activePressedKeys={activePressedKeys}
        isHoveringKeyRef={isHoveringKeyRef}
        onKeyInteraction={onKeyInteraction}
        onPhoneClickInDesk={onPhoneClickInDesk}
        onHoveredKeyChange={onHoveredKeyChange}
        onKeyPointerActiveChange={setPointerLockedByKey}
        onMetrics={onMetrics}
        onFrameRendered={onFrameRendered}
        onLoadError={onLoadError}
        benchmarkSpin={benchmarkSpin}
      />

      <PhoneCameraRig
        sceneMode={resolvedSceneMode}
        hasDesk={hasDesk}
        cameraPreset={cameraPreset}
        cameraViewNonce={cameraViewNonce}
        pointerLockedByKey={pointerLockedByKey}
        isHoveringKeyRef={isHoveringKeyRef}
        onEnterInspectByDrag={handleEnterInspectByDrag}
        onDoubleClickToggle={handleDoubleClickToggle}
      />

      <AdaptiveQualityMonitor quality={quality} onPerfDegrade={onPerfDegrade} />

      {offscreenPost && (
        <ScenePostPipeline
          hdrOffscreen={renderOptions.hdrOffscreen}
          msaa={renderOptions.msaa}
          gtao={renderOptions.gtao}
          smaa={renderOptions.smaa}
          bloom={renderOptions.bloom}
        />
      )}
    </Canvas>
  );
}
