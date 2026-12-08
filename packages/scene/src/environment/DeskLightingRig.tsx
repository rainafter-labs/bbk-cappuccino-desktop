import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useStore } from '@react-three/fiber';
import { evaluateTimeLighting, TIME_OF_DAY_PRESETS } from '@/environment/timeLighting';
import type { QualityTier } from '@/materials/i518Materials';
import type { SceneMode } from '@/types';

export interface DeskLightingRigProps {
  quality: QualityTier;
  sceneMode: SceneMode;
  sceneTimeHours: number;
  lampEnabled: boolean;
  screenPowered: boolean;
  backlight: number;
  agxOutput: boolean;
  lampLightAnchor: THREE.Object3D | null;
}

/**
 * 构建带柔和时段氛围的 HDR 环境贴图（PMREMGenerator sigma=0）。
 * // Why: 根据白昼/黄昏/夜晚三档重建高动态室内+窗景反射贴图，保持手机金属边框与水晶键帽的高光质感同时避免过高显存 churn。
 */
function buildDeskEnvironmentMap(gl: THREE.WebGLRenderer, slot: 'day' | 'dusk' | 'night'): THREE.Texture {
  const envScene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(8, 6, 8),
    new THREE.MeshBasicMaterial({
      color: slot === 'day' ? 0x353c48 : slot === 'dusk' ? 0x362426 : 0x101828,
      side: THREE.BackSide,
    }),
  );
  envScene.add(room);

  // 窗户高光灯箱（-Z 侧，在手机正面反射中形成自然柔和矩形天窗高光）
  const winColor = slot === 'day' ? 0xf6f9ff : slot === 'dusk' ? 0xffae73 : 0x3f5e9a;
  const winIntensity = slot === 'day' ? 14 : slot === 'dusk' ? 10 : 3.2;
  const winPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 2.2),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(winColor).multiplyScalar(winIntensity),
      side: THREE.DoubleSide,
    }),
  );
  winPanel.position.set(0, 1.4, -3.7);
  envScene.add(winPanel);

  // 桌面暖色台灯/台面柔光反弹片
  const deskPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(3.8, 3.8),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(slot === 'night' ? 0xffc688 : 0xe3d6c4).multiplyScalar(slot === 'night' ? 4.2 : 2.1),
      side: THREE.DoubleSide,
    }),
  );
  deskPanel.position.set(0.6, -2.5, 0.2);
  deskPanel.rotation.x = -Math.PI / 2;
  envScene.add(deskPanel);

  // 室内顶侧漫反射柔光条
  const fillPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 2.5),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(slot === 'night' ? 0x3b4d70 : 0xf7f2eb).multiplyScalar(slot === 'night' ? 2.0 : 5.2),
      side: THREE.DoubleSide,
    }),
  );
  fillPanel.position.set(-2.4, 2.3, 2.2);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  const pmrem = new THREE.PMREMGenerator(gl);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0);
  room.geometry.dispose();
  (room.material as THREE.Material).dispose();
  winPanel.geometry.dispose();
  (winPanel.material as THREE.Material).dispose();
  deskPanel.geometry.dispose();
  (deskPanel.material as THREE.Material).dispose();
  fillPanel.geometry.dispose();
  (fillPanel.material as THREE.Material).dispose();
  pmrem.dispose();
  return rt.texture;
}

/** 创建轻量级窗口斜光阴影 Cookie 贴花纹理，供 Low 档替代昂贵实时太阳阴影 */
function createWindowCookieTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255, 240, 212, 0.22)';
  ctx.fillRect(10, 12, 48, 44);
  ctx.fillRect(70, 12, 48, 44);
  ctx.fillRect(10, 68, 48, 46);
  ctx.fillRect(70, 68, 48, 46);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 2009 靠窗书桌全时段动态灯光系统：
 * - 太阳主光 + 自适应阴影正交视锥（书桌全景 `±0.85 m` 与手机特写 `±0.11 m` 自动切换）
 * - 2700K 台灯真实聚光灯（追踪 `Desk_Lamp_LightAnchor`）
 * - Ultra 夜间手机屏幕背光桌面 spill 补光
 */
export function DeskLightingRig({
  quality,
  sceneMode,
  sceneTimeHours,
  lampEnabled,
  screenPowered,
  backlight,
  agxOutput,
  lampLightAnchor,
}: DeskLightingRigProps) {
  const store = useStore();
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const spotLightRef = useRef<THREE.SpotLight>(null);
  const spotTargetRef = useRef<THREE.Object3D>(new THREE.Object3D());
  const cookieMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const lighting = useMemo(() => evaluateTimeLighting(sceneTimeHours, lampEnabled), [sceneTimeHours, lampEnabled]);

  const envSlot: 'day' | 'dusk' | 'night' =
    lighting.lightmapWeights.night > 0.55 ? 'night' : lighting.lightmapWeights.dusk > 0.42 ? 'dusk' : 'day';

  const isClosePhoneMode = sceneMode === 'use' || sceneMode === 'inspect';
  const castSunShadow = quality !== 'low' && lighting.sunIntensity > 0.22;
  const shadowSize = quality === 'ultra' ? 2048 : 1024;
  // Why: 全桌模式需要覆盖书桌、窗框与书本投影（±0.82m），特写使用/检视模式收紧至 ±0.11m 防止自阴影斜条纹
  const shadowExtent = isClosePhoneMode ? 0.11 : 0.82;
  const shadowCenterX = 0;
  const shadowCenterY = isClosePhoneMode ? 0.145 : 0.04;
  const shadowCenterZ = isClosePhoneMode ? 0.14 : 0.04;

  useEffect(() => {
    const { gl, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    invalidate();
  }, [agxOutput, store]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    const envMap = buildDeskEnvironmentMap(gl, envSlot);
    scene.environment = envMap;
    invalidate();
    return () => {
      if (scene.environment === envMap) {
        scene.environment = null;
      }
      envMap.dispose();
    };
  }, [envSlot, store]);

  useEffect(() => {
    const { scene, invalidate } = store.getState();
    scene.environmentIntensity = lighting.envIntensity;
    invalidate();
  }, [lighting.envIntensity, store]);

  useEffect(() => {
    const light = sunLightRef.current;
    if (!light) return;
    light.target.position.set(shadowCenterX, shadowCenterY, shadowCenterZ);
    light.target.updateMatrixWorld();
    if (
      castSunShadow &&
      light.shadow.map &&
      (light.shadow.map.width !== shadowSize || light.shadow.map.height !== shadowSize)
    ) {
      light.shadow.map.dispose();
      light.shadow.map = null;
    }
    light.shadow.camera.left = -shadowExtent;
    light.shadow.camera.right = shadowExtent;
    light.shadow.camera.top = shadowExtent;
    light.shadow.camera.bottom = -shadowExtent;
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.needsUpdate = true;
    store.getState().invalidate();
  }, [castSunShadow, shadowSize, shadowExtent, shadowCenterX, shadowCenterY, shadowCenterZ, store]);

  useEffect(() => {
    const { scene, invalidate } = store.getState();
    const tgt = spotTargetRef.current;
    tgt.position.set(0.03, 0.0, 0.04);
    scene.add(tgt);
    if (spotLightRef.current) {
      spotLightRef.current.target = tgt;
    }
    invalidate();
    return () => {
      scene.remove(tgt);
    };
  }, [store]);

  useEffect(() => {
    const mat = cookieMatRef.current;
    const tex = createWindowCookieTexture();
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

  // 实时跟踪折臂台灯灯头锚点世界坐标，保证台灯臂角度拖拽时聚光点准确随之偏移
  const worldVecRef = useRef(new THREE.Vector3());
  useFrame(() => {
    const spot = spotLightRef.current;
    if (!spot || !lampLightAnchor) return;
    lampLightAnchor.getWorldPosition(worldVecRef.current);
    if (spot.position.distanceToSquared(worldVecRef.current) > 1e-6) {
      spot.position.copy(worldVecRef.current);
      spot.shadow.needsUpdate = true;
      store.getState().invalidate();
    }
  });

  const screenSpillIntensity =
    quality === 'ultra' && screenPowered ? lighting.screenSpillFactor * Math.max(0.15, backlight) * 0.28 : 0;

  const isLowCookieVisible =
    quality === 'low' && lighting.hours > TIME_OF_DAY_PRESETS.morning - 2 && lighting.hours < 18.6;

  return (
    <>
      <color attach="background" args={[lighting.skyBgColor]} />
      <ambientLight intensity={lighting.ambientIntensity} color={lighting.ambientColor} />

      <directionalLight
        ref={sunLightRef}
        position={[
          shadowCenterX + lighting.sunPosition[0],
          shadowCenterY + lighting.sunPosition[1],
          shadowCenterZ + lighting.sunPosition[2],
        ]}
        intensity={lighting.sunIntensity}
        color={lighting.sunColor}
        castShadow={castSunShadow}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-near={0.2}
        shadow-camera-far={7.5}
        shadow-bias={isClosePhoneMode ? -0.00004 : -0.0003}
        shadow-normalBias={isClosePhoneMode ? 0.00014 : 0.0025}
      />

      {/* 室内柔和补光（模拟白墙漫反射） */}
      <directionalLight position={[-1.4, 1.3, 1.8]} intensity={0.42} color="#dce8ff" />

      {/* 2700K 台灯聚光 */}
      <spotLight
        ref={spotLightRef}
        position={[0.38, 0.31, 0.02]}
        intensity={lighting.lampIntensity}
        color="#ffcf96"
        angle={0.68}
        penumbra={0.58}
        distance={2.2}
        decay={1.6}
        castShadow={quality === 'ultra' && lampEnabled}
        shadow-mapSize-width={512}
        shadow-mapSize-height={512}
        shadow-bias={-0.0004}
      />

      {/* Ultra 档夜晚手机屏幕微弱溢光 */}
      {screenSpillIntensity > 0.005 && (
        <pointLight
          position={[0.0, 0.075, 0.08]}
          intensity={screenSpillIntensity}
          color="#b7d3ff"
          distance={0.42}
          decay={2}
        />
      )}

      {/* Low 档窗框光影 Cookie 替代面片 */}
      {isLowCookieVisible && (
        <mesh
          position={[0.04, 0.0036, 0.02]}
          rotation={[-Math.PI / 2, 0, -0.22]}
          renderOrder={1}
          userData={{ bbkExcludeFromGtao: true }}
        >
          <planeGeometry args={[0.76, 0.52]} />
          <meshBasicMaterial
            ref={cookieMatRef}
            transparent
            depthWrite={false}
            opacity={0.45}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
    </>
  );
}
