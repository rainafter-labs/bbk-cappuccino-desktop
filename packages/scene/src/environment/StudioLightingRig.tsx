import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '@react-three/fiber';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { getStudioBackdropPalette } from '@/environment/StudioBackdrop';
import { buildStudioEnvironmentMap, type QualityTier } from '@/materials/i518Materials';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';
import type { LightingPreset, StudioTheme } from '@/types';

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
// High/Ultra 保留 1 盏偏侧高位左前柔光箱，位于平视 Clearcoat 镜面锥之外，既充分提亮白机漫反射又不在黑机正面产生灰白眩光。
const PRIMARY_KEY_AREA_LIGHT: StudioAreaLightSpec = {
  id: 'Light_Key_FrontL',
  position: [-0.42, 0.4, 0.32],
  width: 0.4,
  height: 0.48,
  intensity: 3.75,
  studioColor: '#fffcf8',
  warmColor: '#ffe5c6',
};

export interface StudioLightingRigProps {
  quality: QualityTier;
  lightingPreset: LightingPreset;
  agxOutput: boolean;
  theme?: StudioTheme;
}

/**
 * Blender Cycles 同源高对比度商业摄影棚照明系统（HDR IBL 烘焙加速版）：
 * - 低底噪暗室穹顶 + 高仰角斜射主/补/轮廓灯箱 + 平视反射带负补光旗板烘焙进 `sigma = 0` HDR PMREM
 * - High/Ultra 保留 1 盏偏侧高位主力 `RectAreaLight`（Low 档 0 盏纯 IBL+方向光，极大解放核显算力）
 * - 1 盏按需更新的高精度 `DirectionalLight` 负责地面柔和投影与键缝立体感
 */
export function StudioLightingRig({ quality, lightingPreset, agxOutput, theme = 'light' }: StudioLightingRigProps) {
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
    const palette = getStudioBackdropPalette(lightingPreset, theme);
    // Why: 视觉背景由 StudioBackdrop 的四周向中心径向渐变穹顶主导，此处提供与其外缘一致的线性兜底色。
    return new THREE.Color().setRGB(...palette.surroundEdge, THREE.LinearSRGBColorSpace);
  }, [lightingPreset, theme]);

  // Why: 使用 useLayoutEffect 在首帧渲染前同步绑定色调映射、HDR IBL 环境贴图与主阴影光目标点，
  // 避免本地缓存极速命中 GLB 时出现首帧无环境光或阴影视锥未对准的闪烁。
  useLayoutEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  }, [agxOutput, store]);

  useLayoutEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const envMap = buildStudioEnvironmentMap(gl, lightingPreset);
    scene.environment = envMap;
    // Why: 沿用 B6 校准系数 1.12（暖光 1.16），配合高仰角灯箱与平视负补光旗板兼顾白机通透瓷釉与黑机深邃烤漆。
    scene.environmentIntensity = isWarm ? 1.16 : 1.12;
    scene.background = bgColor;
    // Why: 台面边缘改为自行径向透明羽化融入渐变背景，不再挂接全局高亮度 FogExp2，彻底消除罩在黑机上的灰白雾层。
    scene.fog = null;
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
    return () => {
      if (scene.environment === envMap) {
        scene.environment = null;
      }
      envMap.dispose();
    };
  }, [lightingPreset, isWarm, bgColor, store]);

  useLayoutEffect(() => {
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
      {/* Why: 环境底光克制在 0.13，既避免无方向漫反射把黑机正面洗成灰色，又保住黑漆微弱过渡与白机通透键缝 AO 暗线 */}
      <ambientLight ref={ambientLightRef} intensity={isWarm ? 0.125 : 0.13} color={isWarm ? '#fff0dd' : '#f4f7fc'} />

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

      {/* 主阴影平行光：高仰角侧前方自然主光，保持白机正面亮润同时避开正视镜面眩光，投射细腻落地柔影 */}
      <directionalLight
        ref={keyShadowLightRef}
        position={isWarm ? [-0.3, 0.58, 0.46] : [-0.32, 0.6, 0.46]}
        intensity={isWarm ? 2.18 : 2.1}
        color={isWarm ? '#ffe8cc' : '#fffdf8'}
        castShadow={castShadow}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-radius={4.8}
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
