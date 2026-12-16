import { useCallback, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type RootState } from '@react-three/fiber';
import { PhoneCameraRig } from '@/camera/PhoneCameraRig';
import { LoadedPhoneContainer } from '@/components/LoadedPhoneContainer';
import { StudioBackdrop } from '@/environment/StudioBackdrop';
import { StudioLightingRig } from '@/environment/StudioLightingRig';
import {
  installAgxMediumHighContrastToneMapping,
  installSmoothPcfShadowPatch,
  installZeroLodTransmissionPatch,
} from '@/materials/agxToneMapping';
import { AdaptiveQualityMonitor } from '@/metrics/AdaptiveQualityMonitor';
import { SceneRenderPipeline } from '@/pipeline/SceneRenderPipeline';
import { getDefaultRenderOptions, resolveEffectiveDpr } from '@/renderOptions';
import type { PhoneBenchSceneProps, SceneMode } from '@/types';

/**
 * Blender Cycles 同源高级棚拍 3D 舞台 + 可玩 BBK i518 机模主渲染场景。
 * // Why: 默认启用按需重绘（`frameloop="demand"`）与统一高性能渲染管线：
 * // 静止游玩态通过静态舞台缓存 + LCD 局部增量合成将每帧压至 3~4 Draw Calls；
 * // 动态旋转态以 HDR IBL 烘焙、半分辨率 Scissor 裁剪 GTAO、Dual Kawase Bloom 与单 Pass 合并输出保障高帧率与 B6 级画质。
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
    theme = 'light',
    cameraMode = 'use',
    sceneMode,
    gpuPowerPreference = 'default',
    cameraPreset = 'inspect',
    cameraViewNonce = 0,
    showKeyHints = false,
    latestFrame,
    subscribeFrames,
    activePressedKeys,
    onKeyInteraction,
    onCameraModeChange,
    onSceneModeChange,
    onPerfDegrade,
    onHoveredKeyChange,
    onMetrics,
    onFrameRendered,
    onBackdropUpdated,
    onLoadError,
    benchmarkSpin = false,
  } = props;

  const isHoveringKeyRef = useRef(false);
  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pointerLockedByKey, setPointerLockedByKey] = useState(false);
  const [devicePixelRatio] = useState(() =>
    typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1,
  );

  const renderOptions = explicitRenderOptions ?? getDefaultRenderOptions(quality);
  const resolvedSceneMode: SceneMode = sceneMode ?? cameraMode;

  const effectiveDpr = resolveEffectiveDpr(quality, renderOptions.supersample, devicePixelRatio);

  const handleGlCreated = (state: RootState) => {
    installAgxMediumHighContrastToneMapping();
    installSmoothPcfShadowPatch();
    installZeroLodTransmissionPatch();
    state.gl.toneMapping = renderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    state.gl.toneMappingExposure = 1.0;
    state.gl.outputColorSpace = THREE.SRGBColorSpace;
    // Why: 关闭每帧自动阴影更新，改为由 SceneRenderPipeline 按需更新（机身静止/纯旋转相机时 Shadow Pass 为 0）。
    state.gl.shadowMap.autoUpdate = false;
    state.gl.shadowMap.needsUpdate = true;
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
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {/* Why: 供 Liquid Glass dom-snapshot 真实折射 3D 手机与屏幕的低分辨率 2D 镜像背景层（置于不透明 3D 画布正下方对人眼不可见），
          兼顾 preserveDrawingBuffer: false 零拷贝性能与官方液态玻璃折射效果。 */}
      <canvas
        ref={backdropCanvasRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      {/* Why: 标记 data-glass-skip 让 Liquid Glass 跳过 3D WebGL 画布而直接采样下方 2D 镜像层，
          从而安全关闭 preserveDrawingBuffer 恢复硬件零拷贝 SwapChain Page Flip。 */}
      <div data-glass-skip="" style={{ position: 'relative', zIndex: 1, width: '100%', height: '100%' }}>
        <Canvas
          shadows={{ enabled: quality !== 'low', type: THREE.PCFShadowMap }}
          dpr={effectiveDpr}
          frameloop={benchmarkSpin || vibrator ? 'always' : 'demand'}
          camera={{
            position: [0, 0.0953, 0.258],
            fov: 34,
            near: 0.004,
            far: 32,
          }}
          gl={{
            antialias: !renderOptions.msaa,
            alpha: false,
            powerPreference: gpuPowerPreference,
            preserveDrawingBuffer: false,
            toneMapping: renderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping,
            toneMappingExposure: 1.0,
          }}
          onCreated={handleGlCreated}
        >
          <StudioLightingRig
            quality={quality}
            lightingPreset={lightingPreset}
            agxOutput={renderOptions.agxOutput}
            theme={theme}
          />

          <StudioBackdrop visible={studioBackdrop} lightingPreset={lightingPreset} theme={theme} />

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
            subscribeFrames={subscribeFrames}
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

          <SceneRenderPipeline
            quality={quality}
            hdrOffscreen={renderOptions.hdrOffscreen}
            msaa={renderOptions.msaa}
            gtao={renderOptions.gtao}
            smaa={renderOptions.smaa}
            bloom={renderOptions.bloom}
            agxOutput={renderOptions.agxOutput}
            benchmarkSpin={benchmarkSpin}
            vibrator={vibrator}
            backdropCanvasRef={backdropCanvasRef}
            onBackdropUpdated={onBackdropUpdated}
          />
        </Canvas>
      </div>
    </div>
  );
}
