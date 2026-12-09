import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '@react-three/fiber';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { buildStudioEnvironmentMap, type QualityTier } from '@/materials/i518Materials';
import type { LightingPreset } from '@/types';

let rectAreaUniformsInitialized = false;

function ensureRectAreaUniforms(): void {
  if (!rectAreaUniformsInitialized) {
    RectAreaLightUniformsLib.init();
    rectAreaUniformsInitialized = true;
  }
}

interface StudioAreaLightSpec {
  id: string;
  position: [number, number, number];
  width: number;
  height: number;
  intensity: number;
  studioColor: string;
  warmColor: string;
  lowIncluded: boolean;
}

const PHONE_STUDIO_CENTER: [number, number, number] = [0, 0.0725, 0];

// Why: 对齐 Blender `build_i518.py::setup_studio_and_cameras` 6 盏面光拓扑并保持高仰角错开正面镜面反射，
// 既赋予金属边框、水晶键帽与陶瓷釉面立体高光，又避免在正对 Use 视角造成正面眩光。
const STUDIO_AREA_LIGHTS: ReadonlyArray<StudioAreaLightSpec> = [
  {
    id: 'Light_Key_FrontL',
    position: [-0.42, 0.36, 0.3],
    width: 0.34,
    height: 0.44,
    intensity: 2.55,
    studioColor: '#fffaf5',
    warmColor: '#ffdfc0',
    lowIncluded: true,
  },
  {
    id: 'Light_Fill_FrontR',
    position: [0.4, 0.3, 0.26],
    width: 0.38,
    height: 0.4,
    intensity: 1.7,
    studioColor: '#f2f7ff',
    warmColor: '#ffe7d1',
    lowIncluded: true,
  },
  {
    id: 'Light_Spec_Crystal',
    position: [-0.26, 0.42, 0.3],
    width: 0.46,
    height: 0.3,
    intensity: 1.85,
    studioColor: '#fffcf9',
    warmColor: '#ffe8ce',
    lowIncluded: false,
  },
  {
    id: 'Light_Rim_BackR',
    position: [0.35, 0.32, -0.34],
    width: 0.28,
    height: 0.48,
    intensity: 3.4,
    studioColor: '#fafaff',
    warmColor: '#ffd4ab',
    lowIncluded: true,
  },
  {
    id: 'Light_Rim_BackL',
    position: [-0.37, 0.28, -0.32],
    width: 0.36,
    height: 0.46,
    intensity: 2.35,
    studioColor: '#f5f7ff',
    warmColor: '#ffe0c4',
    lowIncluded: false,
  },
  {
    id: 'Light_Top_Bounce',
    position: [0.0, 0.56, 0.02],
    width: 0.55,
    height: 0.35,
    intensity: 2.0,
    studioColor: '#ffffff',
    warmColor: '#fff0dd',
    lowIncluded: false,
  },
];

export interface StudioLightingRigProps {
  quality: QualityTier;
  lightingPreset: LightingPreset;
  agxOutput: boolean;
}

/**
 * Blender Cycles 同源高对比度摄影棚照明系统：
 * - 6 盏物理尺寸对标 `build_i518.py` 的 `RectAreaLight`（Low 档裁剪为 3 盏主力面光）
 * - 1 盏高精度 `DirectionalLight` 负责地面投影与微缝深度立体感
 * - `sigma = 0` 高反差暗场棚拍 PMREM 环境贴图 + 与无限地面无缝衔接的指数空间雾
 */
export function StudioLightingRig({ quality, lightingPreset, agxOutput }: StudioLightingRigProps) {
  ensureRectAreaUniforms();
  const store = useStore();
  const keyShadowLightRef = useRef<THREE.DirectionalLight>(null);
  const isWarm = lightingPreset === 'warm';
  const castShadow = quality !== 'low';
  const shadowSize = quality === 'ultra' ? 2048 : 1024;

  const activeLights = useMemo(
    () => (quality === 'low' ? STUDIO_AREA_LIGHTS.filter((l) => l.lowIncluded) : STUDIO_AREA_LIGHTS),
    [quality],
  );

  const bgColor = useMemo(() => {
    const col = new THREE.Color();
    // Why: 直接以线性 RGB 写入 Studio_World 背景与指数雾色，保证无限延伸地面与地平线完全融合无接缝。
    if (isWarm) {
      col.setRGB(0.088, 0.07, 0.056, THREE.LinearSRGBColorSpace);
    } else {
      col.setRGB(0.076, 0.08, 0.087, THREE.LinearSRGBColorSpace);
    }
    return col;
  }, [isWarm]);

  useEffect(() => {
    const { gl, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    invalidate();
  }, [agxOutput, store]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const envMap = buildStudioEnvironmentMap(gl, lightingPreset);
    const fog = new THREE.FogExp2(bgColor, 0.45);
    scene.environment = envMap;
    scene.environmentIntensity = isWarm ? 0.8 : 0.76;
    scene.background = bgColor;
    scene.fog = fog;
    invalidate();
    return () => {
      if (scene.environment === envMap) {
        scene.environment = null;
      }
      if (scene.fog === fog) {
        scene.fog = null;
      }
      envMap.dispose();
    };
  }, [lightingPreset, isWarm, bgColor, store]);

  useEffect(() => {
    const dir = keyShadowLightRef.current;
    if (dir) {
      dir.target.position.set(PHONE_STUDIO_CENTER[0], PHONE_STUDIO_CENTER[1], PHONE_STUDIO_CENTER[2]);
      dir.target.updateMatrixWorld();
      if (
        castShadow &&
        dir.shadow.map &&
        (dir.shadow.map.width !== shadowSize || dir.shadow.map.height !== shadowSize)
      ) {
        dir.shadow.map.dispose();
        dir.shadow.map = null;
      }
      dir.shadow.needsUpdate = true;
    }
    store.getState().invalidate();
  }, [castShadow, shadowSize, store]);

  return (
    <>
      <ambientLight intensity={isWarm ? 0.07 : 0.08} color={isWarm ? '#ffe6cc' : '#eef3fc'} />

      {activeLights.map((spec) => (
        <rectAreaLight
          key={spec.id}
          ref={(node) => {
            if (node) {
              node.lookAt(PHONE_STUDIO_CENTER[0], PHONE_STUDIO_CENTER[1], PHONE_STUDIO_CENTER[2]);
            }
          }}
          position={spec.position}
          width={spec.width}
          height={spec.height}
          intensity={spec.intensity}
          color={isWarm ? spec.warmColor : spec.studioColor}
        />
      ))}

      {/* 主阴影平行光：偏侧上方打亮机身同时投射清晰接地投影，避开正视角镜面眩光 */}
      <directionalLight
        ref={keyShadowLightRef}
        position={isWarm ? [-0.28, 0.56, 0.4] : [-0.3, 0.58, 0.42]}
        intensity={isWarm ? 1.15 : 1.05}
        color={isWarm ? '#ffe2c2' : '#fff8ee'}
        castShadow={castShadow}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-radius={4.5}
        shadow-camera-near={0.12}
        shadow-camera-far={2.2}
        shadow-camera-left={-0.12}
        shadow-camera-right={0.12}
        shadow-camera-top={0.12}
        shadow-camera-bottom={-0.12}
        shadow-bias={-0.00004}
        shadow-normalBias={0.00014}
      />
    </>
  );
}
