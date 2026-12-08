import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useThree } from '@react-three/fiber';
import { MeshoptDecoder } from 'meshoptimizer';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { evaluateTimeLighting } from '@/environment/timeLighting';
import type { SceneMode } from '@/types';

export interface DeskAnchors {
  phoneAnchor: THREE.Object3D | null;
  acrylicPanelAnchor: THREE.Object3D | null;
  lampLightAnchor: THREE.Object3D | null;
}

export interface DeskEnvironmentSceneProps {
  deskGlbUrl: string;
  assetBaseUrl: string;
  sceneTimeHours: number;
  lampEnabled: boolean;
  lampTiltDeg: number;
  chargerConnected: boolean;
  headsetConnected: boolean;
  cameraActive: boolean;
  sceneMode: SceneMode;
  onAnchorsReady: (anchors: DeskAnchors) => void;
  onLampToggle?: () => void;
  onLampTiltChange?: (deg: number) => void;
  onToggleCharger?: () => void;
  onToggleHeadset?: () => void;
  onSdCaseClick?: (slotIndex: number) => void;
  onWebcamClick?: () => void;
  onAcrylicStandClick?: () => void;
  onDeskDoubleClick?: () => void;
  onLoadError?: (err: Error) => void;
}

interface LightmapUniformHandles {
  weightsUniform: { value: THREE.Vector3 };
  exteriorNightUniform: { value: number };
}

function injectThreeSlotLightmap(
  mat: THREE.MeshStandardMaterial,
  lmDay: THREE.Texture,
  lmDusk: THREE.Texture,
  lmNight: THREE.Texture,
  weightsUniform: { value: THREE.Vector3 },
): void {
  mat.customProgramCacheKey = () => 'bbk-desk-trilight-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLmDay = { value: lmDay };
    shader.uniforms.uLmDusk = { value: lmDusk };
    shader.uniforms.uLmNight = { value: lmNight };
    shader.uniforms.uLmWeights = weightsUniform;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDeskLmUv;')
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\n#ifdef USE_UV1\n  vDeskLmUv = uv1;\n#else\n  vDeskLmUv = uv;\n#endif',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uLmDay;
uniform sampler2D uLmDusk;
uniform sampler2D uLmNight;
uniform vec3 uLmWeights;
varying vec2 vDeskLmUv;`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
{
  vec3 lmD = texture2D(uLmDay, vDeskLmUv).rgb;
  vec3 lmK = texture2D(uLmDusk, vDeskLmUv).rgb;
  vec3 lmN = texture2D(uLmNight, vDeskLmUv).rgb;
  vec3 lmBlend = lmD * uLmWeights.x + lmK * uLmWeights.y + lmN * uLmWeights.z;
  // Why: 以增量间接漫反射形式叠加在实时直射光与环境光之上，避免暗角死黑并丝滑表达昼/昏/夜色温变化。
  reflectedLight.indirectDiffuse += diffuseColor.rgb * lmBlend * 0.42;
}`,
      );
  };
  mat.needsUpdate = true;
}

function injectExteriorNightMix(
  mat: THREE.MeshStandardMaterial,
  nightTex: THREE.Texture,
  nightUniform: { value: number },
): void {
  mat.customProgramCacheKey = () => 'bbk-desk-exterior-night-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uExtNightTex = { value: nightTex };
    shader.uniforms.uExtNightMix = nightUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uExtNightTex;
uniform float uExtNightMix;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef USE_UV
  vec3 nightWin = texture2D(uExtNightTex, vMapUv).rgb;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.24, uExtNightMix);
  totalEmissiveRadiance += nightWin * (0.15 + uExtNightMix * 1.45);
#endif`,
      );
  };
  mat.needsUpdate = true;
}

function findInteractiveKind(obj: THREE.Object3D | null): string | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const n = cur.name;
    if (
      n === 'Desk_Lamp_Switch' ||
      n === 'Desk_Lamp_ArmLower' ||
      n === 'Desk_Lamp_Head' ||
      n === 'Desk_Prop_UsbCable' ||
      n === 'Desk_Prop_Headset' ||
      n === 'Desk_Prop_Webcam' ||
      n === 'Desk_AcrylicStand' ||
      n.startsWith('Desk_Prop_SdCase_') ||
      n === 'Desk_Tabletop' ||
      n === 'Desk_LeatherMat'
    ) {
      return n;
    }
    cur = cur.parent;
  }
  return null;
}

/**
 * 加载 2009 靠窗书桌 GLB、3 时段 Lightmap 实时混合着色器与全部拟物道具点击/拖拽交互。
 */
export function DeskEnvironmentScene({
  deskGlbUrl,
  assetBaseUrl,
  sceneTimeHours,
  lampEnabled,
  lampTiltDeg,
  chargerConnected,
  headsetConnected,
  cameraActive,
  sceneMode,
  onAnchorsReady,
  onLampToggle,
  onLampTiltChange,
  onToggleCharger,
  onToggleHeadset,
  onSdCaseClick,
  onWebcamClick,
  onAcrylicStandClick,
  onDeskDoubleClick,
  onLoadError,
}: DeskEnvironmentSceneProps) {
  const { gl, invalidate } = useThree();
  const [deskRoot, setDeskRoot] = useState<THREE.Group | null>(null);
  const uniformsRef = useRef<LightmapUniformHandles>({
    weightsUniform: { value: new THREE.Vector3(1, 0, 0) },
    exteriorNightUniform: { value: 0 },
  });
  const refsMap = useRef<{
    lampArmLower?: THREE.Object3D;
    lampBaseRotX: number;
    lampBulbMat?: THREE.MeshStandardMaterial;
    webcamLedMat?: THREE.MeshStandardMaterial;
    usbGroup?: THREE.Object3D;
    usbBasePos?: THREE.Vector3;
    headsetGroup?: THREE.Object3D;
    headsetBasePos?: THREE.Vector3;
  }>({ lampBaseRotX: 0 });
  const lampDragRef = useRef<{ active: boolean; startY: number; startDeg: number }>({
    active: false,
    startY: 0,
    startDeg: 0,
  });

  const onAnchorsReadyRef = useRef(onAnchorsReady);
  const onLoadErrorRef = useRef(onLoadError);
  useEffect(() => {
    onAnchorsReadyRef.current = onAnchorsReady;
  }, [onAnchorsReady]);
  useEffect(() => {
    onLoadErrorRef.current = onLoadError;
  }, [onLoadError]);

  const normalizedBaseUrl = useMemo(() => assetBaseUrl.replace(/\/+$/, ''), [assetBaseUrl]);

  useEffect(() => {
    let cancelled = false;
    const loadedTextures: THREE.Texture[] = [];

    void (async () => {
      try {
        await MeshoptDecoder.ready;
        const gltfLoader = new GLTFLoader();
        gltfLoader.setMeshoptDecoder(MeshoptDecoder);
        const texLoader = new THREE.TextureLoader();

        const loadLmTex = async (filename: string) => {
          const tex = await texLoader.loadAsync(`${normalizedBaseUrl}/${filename}`);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.flipY = false;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
          loadedTextures.push(tex);
          return tex;
        };

        const [gltf, lmDay, lmDusk, lmNight, extNight] = await Promise.all([
          gltfLoader.loadAsync(deskGlbUrl),
          loadLmTex('lightmap-day.png'),
          loadLmTex('lightmap-dusk.png'),
          loadLmTex('lightmap-night.png'),
          loadLmTex('exterior-night.png'),
        ]);
        if (cancelled) {
          for (const tex of loadedTextures) tex.dispose();
          return;
        }

        const root = gltf.scene;
        const phoneAnchor = root.getObjectByName('Desk_Phone_Anchor') ?? null;
        const acrylicPanelAnchor = root.getObjectByName('Desk_AcrylicPanel_Anchor') ?? null;
        const lampLightAnchor = root.getObjectByName('Desk_Lamp_LightAnchor') ?? null;
        const lampArmLower = root.getObjectByName('Desk_Lamp_ArmLower') ?? undefined;
        const usbGroup = root.getObjectByName('Desk_Prop_UsbCable') ?? undefined;
        const headsetGroup = root.getObjectByName('Desk_Prop_Headset') ?? undefined;

        refsMap.current.lampArmLower = lampArmLower;
        refsMap.current.lampBaseRotX = lampArmLower ? lampArmLower.rotation.x : 0;
        refsMap.current.usbGroup = usbGroup;
        refsMap.current.usbBasePos = usbGroup?.position.clone();
        refsMap.current.headsetGroup = headsetGroup;
        refsMap.current.headsetBasePos = headsetGroup?.position.clone();

        root.traverse((obj) => {
          if (obj.name.includes('WindowGlass') || obj.name.includes('AcrylicStand_Plate')) {
            obj.userData.bbkExcludeFromGtao = true;
          }
          if (!(obj instanceof THREE.Mesh)) return;
          obj.receiveShadow = !obj.name.includes('ExteriorBackdrop') && !obj.name.includes('WindowGlass');
          obj.castShadow =
            !obj.name.includes('ExteriorBackdrop') &&
            !obj.name.includes('WindowGlass') &&
            !obj.name.includes('AcrylicStand_Plate');

          const mat = obj.material;
          if (!(mat instanceof THREE.MeshStandardMaterial)) return;

          if (obj.name === 'Desk_ExteriorBackdrop') {
            mat.side = THREE.DoubleSide;
            injectExteriorNightMix(mat, extNight, uniformsRef.current.exteriorNightUniform);
          } else if (obj.name.includes('Desk_Curtain_')) {
            mat.side = THREE.DoubleSide;
          } else if (obj.name === 'Desk_Lamp_Bulb') {
            refsMap.current.lampBulbMat = mat;
          } else if (obj.name === 'Desk_Prop_WebcamLed') {
            refsMap.current.webcamLedMat = mat;
          }

          if (obj.geometry.getAttribute('uv1') && obj.name !== 'Desk_ExteriorBackdrop') {
            injectThreeSlotLightmap(mat, lmDay, lmDusk, lmNight, uniformsRef.current.weightsUniform);
          }
        });

        setDeskRoot(root);
        onAnchorsReadyRef.current({ phoneAnchor, acrylicPanelAnchor, lampLightAnchor });
        invalidate();
      } catch (err) {
        if (!cancelled) onLoadErrorRef.current?.(err as Error);
      }
    })();

    return () => {
      cancelled = true;
      for (const tex of loadedTextures) tex.dispose();
    };
  }, [deskGlbUrl, normalizedBaseUrl, gl, invalidate]);

  // 响应时间与台灯开关，更新 Lightmap 混合权重、灯丝自发光与窗外夜景渐变
  useEffect(() => {
    if (!deskRoot) return;
    const state = evaluateTimeLighting(sceneTimeHours, lampEnabled);
    uniformsRef.current.weightsUniform.value.set(
      state.lightmapWeights.day,
      state.lightmapWeights.dusk,
      state.lightmapWeights.night,
    );
    uniformsRef.current.exteriorNightUniform.value = state.exteriorNightFactor;
    if (refsMap.current.lampBulbMat) {
      refsMap.current.lampBulbMat.emissiveIntensity = lampEnabled ? 2.4 : 0.05;
    }
    invalidate();
  }, [sceneTimeHours, lampEnabled, deskRoot, invalidate]);

  // 响应折臂倾斜角度、充电线、耳机与摄像头指示灯物理状态
  useEffect(() => {
    if (!deskRoot) return;
    const r = refsMap.current;
    if (r.lampArmLower) {
      r.lampArmLower.rotation.x = r.lampBaseRotX + THREE.MathUtils.degToRad(lampTiltDeg);
    }
    if (r.usbGroup && r.usbBasePos) {
      r.usbGroup.position.set(
        r.usbBasePos.x - (chargerConnected ? 0.075 : 0),
        r.usbBasePos.y,
        r.usbBasePos.z + (chargerConnected ? 0.085 : 0),
      );
    }
    if (r.headsetGroup && r.headsetBasePos) {
      r.headsetGroup.position.set(
        r.headsetBasePos.x + (headsetConnected ? 0.055 : 0),
        r.headsetBasePos.y,
        r.headsetBasePos.z + (headsetConnected ? 0.045 : 0),
      );
    }
    if (r.webcamLedMat) {
      r.webcamLedMat.emissive.set(cameraActive ? '#34d399' : '#18241d');
      r.webcamLedMat.emissiveIntensity = cameraActive ? 2.2 : 0.12;
    }
    invalidate();
  }, [lampTiltDeg, chargerConnected, headsetConnected, cameraActive, deskRoot, invalidate]);

  useEffect(() => {
    if (!onLampTiltChange) return;
    const onMove = (ev: PointerEvent) => {
      if (!lampDragRef.current.active) return;
      const dy = lampDragRef.current.startY - ev.clientY;
      const next = Math.max(-22, Math.min(28, Math.round(lampDragRef.current.startDeg + dy * 0.25)));
      onLampTiltChange(next);
    };
    const onUp = () => {
      lampDragRef.current.active = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [onLampTiltChange]);

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    const kind = findInteractiveKind(e.object);
    if (!kind) return;
    if (kind === 'Desk_Lamp_ArmLower' || kind === 'Desk_Lamp_Head') {
      e.stopPropagation();
      lampDragRef.current = { active: true, startY: e.clientY, startDeg: lampTiltDeg };
    }
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (sceneMode === 'onboarding' || sceneMode === 'form2d') return;
    const kind = findInteractiveKind(e.object);
    if (!kind) return;
    if (kind === 'Desk_Lamp_Switch') {
      e.stopPropagation();
      onLampToggle?.();
    } else if (kind === 'Desk_Prop_UsbCable') {
      e.stopPropagation();
      onToggleCharger?.();
    } else if (kind === 'Desk_Prop_Headset') {
      e.stopPropagation();
      onToggleHeadset?.();
    } else if (kind.startsWith('Desk_Prop_SdCase_')) {
      e.stopPropagation();
      const idx = Number(kind.replace('Desk_Prop_SdCase_', '')) || 1;
      onSdCaseClick?.(idx);
    } else if (kind === 'Desk_Prop_Webcam') {
      e.stopPropagation();
      onWebcamClick?.();
    } else if (kind === 'Desk_AcrylicStand') {
      e.stopPropagation();
      onAcrylicStandClick?.();
    }
  };

  const handleDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    const kind = findInteractiveKind(e.object);
    if (kind === 'Desk_Tabletop' || kind === 'Desk_LeatherMat') {
      e.stopPropagation();
      onDeskDoubleClick?.();
    }
  };

  if (!deskRoot) {
    return null;
  }

  return (
    <primitive
      object={deskRoot}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
    />
  );
}
