import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type RootState, useStore } from '@react-three/fiber';
import { I518_CAMERA_PRESETS } from '@bbk-cappuccino/device-i518';
import { PhoneCameraRig } from '@/camera/PhoneCameraRig';
import { LoadedPhoneContainer } from '@/components/LoadedPhoneContainer';
import { ScenePostPipeline } from '@/components/ScenePostPipeline';
import {
  installAgxMediumHighContrastToneMapping,
  installSmoothPcfShadowPatch,
  installZeroLodTransmissionPatch,
} from '@/materials/agxToneMapping';
import { buildStudioEnvironmentMap } from '@/materials/i518Materials';
import { getDefaultRenderOptions, hasOffscreenPostPipeline, resolveEffectiveDpr } from '@/renderOptions';
import type { LightingPreset, PhoneBenchSceneProps } from '@/types';
import type { QualityTier } from '@/materials/i518Materials';

function createSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(0.78, 'rgba(0, 0, 0, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

interface SceneEnvironmentAndLightsProps {
  quality: QualityTier;
  lightingPreset: LightingPreset;
  agxOutput: boolean;
}

/**
 * 管理暗室环境贴图、精细阴影视锥主方向光及补光阵列，并实时同步色调映射开关。
 * // Why: 将环境贴图与阴影矩阵更新放在 Canvas 内部生命周期中，可安全耐受 React 19 StrictMode 双重挂载，
 * // 并将 4.7×11.3 cm 机身的阴影正交视锥收紧至 ±0.09 m，彻底消除默认 10 m 视锥引起的斜向自阴影条纹。
 */
function SceneEnvironmentAndLights({ quality, lightingPreset, agxOutput }: SceneEnvironmentAndLightsProps) {
  const store = useStore();
  const keyLightRef = useRef<THREE.DirectionalLight>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const isWarm = lightingPreset === 'warm';
  const castShadow = quality !== 'low';
  // Why: HIGH 与 ULTRA 均采用 2048 级联精度，保证 0.44 mm 金属分隔条阴影在 0.066 mm/texel 密度下清晰不糊散。
  const shadowSize = 2048;

  useEffect(() => {
    const { gl, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    invalidate();
  }, [agxOutput, store]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const envMap = buildStudioEnvironmentMap(gl);
    scene.environment = envMap;
    // Why: 适度保持通透柔润的棚拍环境反射，在保留金属分隔条与键槽阴影层次的同时避免形成过硬聚光灯反差。
    scene.environmentIntensity = 0.78;
    invalidate();
    return () => {
      if (scene.environment === envMap) {
        scene.environment = null;
      }
      envMap.dispose();
    };
  }, [store]);

  useEffect(() => {
    const mat = shadowMatRef.current;
    const tex = createSoftShadowTexture();
    if (mat && tex) {
      mat.map = tex;
      mat.needsUpdate = true;
      store.getState().invalidate();
    }
    return () => {
      if (mat) {
        mat.map = null;
        mat.needsUpdate = true;
      }
      tex?.dispose();
    };
  }, [store]);

  useEffect(() => {
    const light = keyLightRef.current;
    if (!light || !castShadow) return;
    // Why: Three.js WebGLShadowMap 仅在 shadow.map 为 null 时按新 mapSize 重建深度纹理，切换画质时须主动释放旧图。
    if (light.shadow.map && (light.shadow.map.width !== shadowSize || light.shadow.map.height !== shadowSize)) {
      light.shadow.map.dispose();
      light.shadow.map = null;
    }
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.needsUpdate = true;
    store.getState().invalidate();
  }, [castShadow, shadowSize, store]);

  return (
    <>
      <color attach="background" args={[isWarm ? '#1b1613' : '#151821']} />
      <ambientLight intensity={isWarm ? 0.13 : 0.14} color={isWarm ? '#ffebd6' : '#ffffff'} />
      {/* Why: 将主光从近 65° 极端侧掠角回拉至柔和棚拍顶前倾角，配合 0.14 mm normalBias 与 16 点 PCF 消除机身自阴影条纹并柔化边缘。 */}
      <directionalLight
        ref={keyLightRef}
        position={isWarm ? [-0.2, 0.48, 0.48] : [-0.22, 0.52, 0.5]}
        intensity={isWarm ? 2.75 : 2.65}
        color={isWarm ? '#ffdfba' : '#fff6eb'}
        castShadow={castShadow}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-0.068}
        shadow-camera-right={0.068}
        shadow-camera-top={0.068}
        shadow-camera-bottom={-0.068}
        shadow-camera-near={0.52}
        shadow-camera-far={0.92}
        shadow-bias={-0.00008}
        shadow-normalBias={0.00014}
        shadow-radius={2.6}
        shadow-intensity={0.68}
      />
      <directionalLight
        position={[0.42, 0.25, -0.32]}
        intensity={isWarm ? 0.85 : 1.0}
        color={isWarm ? '#b3c9f0' : '#bfd8ff'}
      />
      <directionalLight
        position={[0.15, -0.35, 0.25]}
        intensity={isWarm ? 0.16 : 0.14}
        color={isWarm ? '#ffc794' : '#ffd8b8'}
      />

      <mesh
        position={[0, -0.0585, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.14, 0.09, 1]}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial ref={shadowMatRef} transparent opacity={isWarm ? 0.58 : 0.46} depthWrite={false} />
      </mesh>
    </>
  );
}

/**
 * BBK i518 3D 可玩场景与基准验证顶层组件。
 * // Why: 默认使用 `frameloop="demand"` 按需渲染省电；仅在交互、来帧、相机过渡、振动或旋转基准期间按需触发重绘。
 */
export function PhoneBenchScene(props: PhoneBenchSceneProps) {
  const isHoveringKeyRef = useRef(false);
  const [pointerLockedByKey, setPointerLockedByKey] = useState(false);

  const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const resolvedRenderOptions = props.renderOptions ?? getDefaultRenderOptions(props.quality);
  const dpr = resolveEffectiveDpr(props.quality, resolvedRenderOptions.supersample, nativeDpr);
  const usePostPipeline = hasOffscreenPostPipeline(resolvedRenderOptions);
  const cameraMode = props.cameraMode ?? (props.benchmarkSpin ? 'inspect' : 'use');
  const lightingPreset = props.lightingPreset ?? 'studio';
  const initialCam = cameraMode === 'use' ? I518_CAMERA_PRESETS.use : I518_CAMERA_PRESETS.inspect;

  // Why: 在 Canvas `onCreated` 中一次性初始化 AgX-MHC 曲线、Zero-LOD 与 16 点 PCF 补丁，隔离 R3F 命令式状态变更。
  const handleCanvasCreated = (state: RootState) => {
    installAgxMediumHighContrastToneMapping();
    installZeroLodTransmissionPatch();
    installSmoothPcfShadowPatch();
    state.gl.toneMapping = resolvedRenderOptions.agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    state.gl.toneMappingExposure = 1.0;
    state.gl.outputColorSpace = THREE.SRGBColorSpace;
    state.gl.shadowMap.type = THREE.PCFShadowMap;
  };

  return (
    <Canvas
      shadows={props.quality !== 'low' ? 'percentage' : false}
      dpr={dpr}
      frameloop={props.benchmarkSpin ? 'always' : 'demand'}
      onCreated={handleCanvasCreated}
      camera={{
        position: initialCam.position,
        fov: initialCam.fov,
        near: 0.002,
        far: 10,
      }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      }}
    >
      <SceneEnvironmentAndLights
        quality={props.quality}
        lightingPreset={lightingPreset}
        agxOutput={resolvedRenderOptions.agxOutput}
      />

      <LoadedPhoneContainer
        {...props}
        isHoveringKeyRef={isHoveringKeyRef}
        onKeyPointerActiveChange={setPointerLockedByKey}
      />

      <PhoneCameraRig
        cameraMode={cameraMode}
        cameraPreset={props.cameraPreset}
        cameraViewNonce={props.cameraViewNonce}
        pointerLockedByKey={pointerLockedByKey}
        isHoveringKeyRef={isHoveringKeyRef}
        onCameraModeChange={props.onCameraModeChange}
      />

      {usePostPipeline && (
        <ScenePostPipeline
          hdrOffscreen={resolvedRenderOptions.hdrOffscreen}
          msaa={resolvedRenderOptions.msaa}
          gtao={resolvedRenderOptions.gtao}
          smaa={resolvedRenderOptions.smaa}
          bloom={resolvedRenderOptions.bloom}
        />
      )}
    </Canvas>
  );
}

export const PhonePlayScene = PhoneBenchScene;
