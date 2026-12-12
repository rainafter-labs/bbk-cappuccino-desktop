import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '@react-three/fiber';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { buildStudioEnvironmentMap, type QualityTier } from '@/materials/i518Materials';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';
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
}

const PHONE_STUDIO_CENTER: [number, number, number] = [0, 0.0568, 0];
const LCD_OVERLAY_LAYER = 2;

// Why: 其余静态棚拍柔光天窗/侧窗灯箱已以线性 HDR 辐亮度精确烘焙进 sigma=0 PMREM 环境贴图；
// High/Ultra 保留 1 盏大面积左前自然柔光箱提供细腻物理衰减与金属棱角高光，避免多盏面光导致 Clearcoat LTC 开销翻倍。
const PRIMARY_KEY_AREA_LIGHT: StudioAreaLightSpec = {
  id: 'Light_Key_FrontL',
  position: [-0.46, 0.42, 0.34],
  width: 0.56,
  height: 0.62,
  intensity: 2.65,
  studioColor: '#fffdfb',
  warmColor: '#ffe9cf',
};

export interface StudioLightingRigProps {
  quality: QualityTier;
  lightingPreset: LightingPreset;
  agxOutput: boolean;
}

/**
 * Blender Cycles 同源高对比度摄影棚照明系统（HDR IBL 烘焙加速版）：
 * - 5 盏静态补光/轮廓/天窗面光烘焙进高反差 `sigma = 0` HDR PMREM 环境贴图
 * - High/Ultra 保留 1 盏主力左前 `RectAreaLight`（Low 档 0 盏纯 IBL+方向光，极大解放核显算力）
 * - 1 盏按需更新的高精度 `DirectionalLight` 负责地面投影与微缝立体感
 */
export function StudioLightingRig({ quality, lightingPreset, agxOutput }: StudioLightingRigProps) {
  if (quality !== 'low') {
    ensureRectAreaUniforms();
  }
  const store = useStore();
  const keyShadowLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientLightRef = useRef<THREE.AmbientLight>(null);
  const isWarm = lightingPreset === 'warm';
  const castShadow = quality !== 'low';
  // Why: 手机阴影视锥体仅 0.24m × 0.24m，1024² 分辨率单 texel 仅 0.23 mm；Ultra 用 1536² 兼顾微距锐度与显存带宽。
  const shadowSize = quality === 'ultra' ? 1536 : 1024;
  const showKeyAreaLight = quality !== 'low';

  const bgColor = useMemo(() => {
    const col = new THREE.Color();
    // Why: 直接以线性 RGB 写入高明度柔和自然光白棚背景与指数雾色，与 StudioBackdrop 地平线完全一致无接缝。
    if (isWarm) {
      col.setRGB(1.68, 1.54, 1.36, THREE.LinearSRGBColorSpace);
    } else {
      col.setRGB(1.58, 1.62, 1.68, THREE.LinearSRGBColorSpace);
    }
    return col;
  }, [isWarm]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  }, [agxOutput, store]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const envMap = buildStudioEnvironmentMap(gl, lightingPreset);
    const fog = new THREE.FogExp2(bgColor, 0.28);
    scene.environment = envMap;
    // Why: 高调白棚下将环境贴图强度设为 1.12（暖白 1.16），使白机瓷釉纯净亮泽、黑机与金属中框层次分明。
    scene.environmentIntensity = isWarm ? 1.16 : 1.12;
    scene.background = bgColor;
    scene.fog = fog;
    getSceneCoordinator(scene).markStageDirty(false);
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
    const { scene, invalidate } = store.getState();
    if (ambientLightRef.current) {
      ambientLightRef.current.layers.enable(LCD_OVERLAY_LAYER);
    }
    const dir = keyShadowLightRef.current;
    if (dir) {
      dir.layers.enable(LCD_OVERLAY_LAYER);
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
    getSceneCoordinator(scene).markShadowDirty();
    invalidate();
  }, [castShadow, shadowSize, store]);

  return (
    <>
      <ambientLight ref={ambientLightRef} intensity={isWarm ? 0.34 : 0.36} color={isWarm ? '#fff4e6' : '#f8faff'} />

      {showKeyAreaLight && (
        <rectAreaLight
          key={PRIMARY_KEY_AREA_LIGHT.id}
          ref={(node) => {
            if (node) {
              node.layers.enable(LCD_OVERLAY_LAYER);
              node.lookAt(PHONE_STUDIO_CENTER[0], PHONE_STUDIO_CENTER[1], PHONE_STUDIO_CENTER[2]);
            }
          }}
          position={PRIMARY_KEY_AREA_LIGHT.position}
          width={PRIMARY_KEY_AREA_LIGHT.width}
          height={PRIMARY_KEY_AREA_LIGHT.height}
          intensity={PRIMARY_KEY_AREA_LIGHT.intensity}
          color={isWarm ? PRIMARY_KEY_AREA_LIGHT.warmColor : PRIMARY_KEY_AREA_LIGHT.studioColor}
        />
      )}

      {/* 主阴影平行光：模拟柔和自然天窗侧上方主光，投射自然细腻的落地柔影 */}
      <directionalLight
        ref={keyShadowLightRef}
        position={isWarm ? [-0.32, 0.66, 0.42] : [-0.34, 0.68, 0.44]}
        intensity={isWarm ? 1.82 : 1.78}
        color={isWarm ? '#ffebd1' : '#fffdf9'}
        castShadow={castShadow}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-radius={5.5}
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
