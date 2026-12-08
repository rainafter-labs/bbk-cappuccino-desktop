import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, type RootState } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { I518_CAMERA_PRESETS } from '@bbk-cappuccino/device-i518';
import { LoadedPhoneContainer } from '@/components/LoadedPhoneContainer';
import { installAgxMediumHighContrastToneMapping, installZeroLodTransmissionPatch } from '@/materials/agxToneMapping';
import { buildStudioEnvironmentMap } from '@/materials/i518Materials';
import type { PhoneBenchSceneProps } from '@/types';

/**
 * BBK i518 3D 基准验证场景顶层组件。
 * // Why: 默认使用 `frameloop="demand"` 按需渲染省电；仅在交互、来帧或旋转基准期间按需触发重绘。
 */
export function PhoneBenchScene(props: PhoneBenchSceneProps) {
  const envMapRef = useRef<THREE.Texture | null>(null);
  const dpr: [number, number] = props.quality === 'ultra' ? [1, 2] : props.quality === 'high' ? [1, 1.5] : [1, 1];

  useEffect(() => {
    return () => {
      envMapRef.current?.dispose();
      envMapRef.current = null;
    };
  }, []);

  // Why: 在 Canvas `onCreated` 中一次性初始化 AgX-MHC 曲线、Zero-LOD 补丁与暗室 HDR 环境贴图，隔离 R3F 命令式状态变更。
  const handleCanvasCreated = (state: RootState) => {
    installAgxMediumHighContrastToneMapping();
    installZeroLodTransmissionPatch();
    state.gl.toneMapping = THREE.CustomToneMapping;
    state.gl.toneMappingExposure = 1.0;
    state.gl.outputColorSpace = THREE.SRGBColorSpace;

    envMapRef.current?.dispose();
    const envMap = buildStudioEnvironmentMap(state.gl);
    envMapRef.current = envMap;
    state.scene.environment = envMap;
    state.scene.environmentIntensity = 1.0;
  };

  return (
    <Canvas
      shadows={props.quality !== 'low'}
      dpr={dpr}
      frameloop={props.benchmarkSpin ? 'always' : 'demand'}
      onCreated={handleCanvasCreated}
      camera={{
        position: I518_CAMERA_PRESETS.inspect.position,
        fov: I518_CAMERA_PRESETS.inspect.fov,
        near: 0.002,
        far: 10,
      }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      }}
    >
      <color attach="background" args={['#1a1d24']} />
      <ambientLight intensity={0.28} />
      <directionalLight
        position={[0.35, 0.45, 0.5]}
        intensity={2.4}
        color="#fff6eb"
        castShadow={props.quality !== 'low'}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-0.4, 0.25, -0.35]} intensity={1.1} color="#bfd8ff" />
      <directionalLight position={[0.15, -0.35, 0.25]} intensity={0.55} color="#ffd8b8" />
      <LoadedPhoneContainer {...props} />
      <OrbitControls enableDamping dampingFactor={0.08} minDistance={0.06} maxDistance={0.65} target={[0, 0.002, 0]} />
    </Canvas>
  );
}
