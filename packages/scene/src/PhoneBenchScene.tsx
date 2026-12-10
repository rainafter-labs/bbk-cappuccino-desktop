import { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type RootState } from '@react-three/fiber';
import { PhoneCameraRig } from '@/camera/PhoneCameraRig';
import { LoadedPhoneContainer } from '@/components/LoadedPhoneContainer';
import { ScenePostPipeline } from '@/components/ScenePostPipeline';
import { StudioBackdrop } from '@/environment/StudioBackdrop';
import { StudioLightingRig } from '@/environment/StudioLightingRig';
import {
  installAgxMediumHighContrastToneMapping,
  installSmoothPcfShadowPatch,
  installZeroLodTransmissionPatch,
} from '@/materials/agxToneMapping';
import { AdaptiveQualityMonitor } from '@/metrics/AdaptiveQualityMonitor';
import { getDefaultRenderOptions, hasOffscreenPostPipeline, resolveEffectiveDpr } from '@/renderOptions';
import type { PhoneBenchSceneProps, SceneMode } from '@/types';

/**
 * Blender Cycles 同源高级棚拍 3D 舞台 + 可玩 BBK i518 机模主渲染场景。
 * // Why: 默认启用按需重绘（`frameloop="demand"`）与线性 HDR + AgX-MHC 离屏后处理管线，
 * // 以 6 盏物理尺寸面光、高反差 PMREM 环境与渐变反射底面还原线下棚拍质感。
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
    studioBackdrop = true,
    cameraMode = 'use',
    sceneMode,
    gpuPowerPreference = 'default',
    cameraPreset = 'inspect',
    cameraViewNonce = 0,
    showKeyHints = false,
    latestFrame,
    activePressedKeys,
    onKeyInteraction,
    onCameraModeChange,
    onSceneModeChange,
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

  const renderOptions = explicitRenderOptions ?? getDefaultRenderOptions(quality);
  const resolvedSceneMode: SceneMode = sceneMode ?? cameraMode;

  const effectiveDpr = resolveEffectiveDpr(quality, renderOptions.supersample, devicePixelRatio);
  const offscreenPost = hasOffscreenPostPipeline(renderOptions);

  const handleGlCreated = (state: RootState) => {
    installAgxMediumHighContrastToneMapping();
    installSmoothPcfShadowPatch();
    installZeroLodTransmissionPatch();
    state.gl.toneMapping = renderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    state.gl.toneMappingExposure = 1.0;
    state.gl.outputColorSpace = THREE.SRGBColorSpace;
  };

  const handleEnterInspectByDrag = useCallback(() => {
    onCameraModeChange?.('inspect');
    onSceneModeChange?.('inspect');
  }, [onCameraModeChange, onSceneModeChange]);

  const handleDoubleClickToggle = useCallback(() => {
    const next = resolvedSceneMode === 'inspect' ? 'use' : 'inspect';
    onCameraModeChange?.(next);
    onSceneModeChange?.(next);
  }, [resolvedSceneMode, onCameraModeChange, onSceneModeChange]);

  return (
    <Canvas
      shadows={{ enabled: quality !== 'low', type: THREE.PCFShadowMap }}
      dpr={effectiveDpr}
      frameloop={benchmarkSpin || vibrator ? 'always' : 'demand'}
      camera={{
        position: [0, 0.111, 0.258],
        fov: 34,
        near: 0.004,
        far: 32,
      }}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: gpuPowerPreference,
        // Why: Liquid Glass UI 的 dom-snapshot 通过 drawImage 读取 3D 画布实现真实透明折射；场景静止时走 frameloop="demand"。
        preserveDrawingBuffer: true,
        toneMapping: renderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping,
        toneMappingExposure: 1.0,
      }}
      onCreated={handleGlCreated}
    >
      <StudioLightingRig quality={quality} lightingPreset={lightingPreset} agxOutput={renderOptions.agxOutput} />

      <StudioBackdrop visible={studioBackdrop} lightingPreset={lightingPreset} />

      <LoadedPhoneContainer
        glbUrl={glbUrl}
        manifest={manifest}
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
        onHoveredKeyChange={onHoveredKeyChange}
        onKeyPointerActiveChange={setPointerLockedByKey}
        onMetrics={onMetrics}
        onFrameRendered={onFrameRendered}
        onLoadError={onLoadError}
        benchmarkSpin={benchmarkSpin}
      />

      <PhoneCameraRig
        sceneMode={resolvedSceneMode}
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
