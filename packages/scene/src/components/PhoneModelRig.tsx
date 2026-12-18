import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { I518_PHONE_POSES, type I518KeyId, type I518ManifestV1 } from '@bbk-cappuccino/device-i518';
import type { EmuFrameEvent } from '@bbk-cappuccino/emu-client';
import { KeyHintOverlay } from '@/components/KeyHintOverlay';
import {
  hideUnpreparedPhoneRoot,
  initializePhoneModelInScene,
  syncPhoneVariantInScene,
} from '@/components/phoneModelInit';
import {
  buildKeyTargets,
  isObjectEffectivelyVisible,
  resolveSemanticKeyFromHit,
  resolveVisibleKeyTarget,
  stepKeyAnimations,
} from '@/interaction/keypadHit';
import type { AppliedMaterialsHandle } from '@/materials/i518Materials';
import { LcdTextureController } from '@/materials/lcdTexture';
import { FpsMetricsTracker } from '@/metrics/fpsTracker';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';
import type { PhoneBenchSceneProps } from '@/types';

// Why: i518 GLB 节点原点位于机身底面，向下偏移半高 -0.0565m 后外层定位组中心即严格对齐机身几何中心；
// 搭配外层 studio.position.y = 0.0568m，使机身底面稳立于 Y = 0.0003m（紧贴地面且避免与阴影层 Z-fighting）。
const CENTER_PIVOT_OFFSET: [number, number, number] = [0, -0.0565, 0];
const PHONE_CENTER_WORLD = new THREE.Vector3(0, 0.0568, 0);
const tempCamDir = new THREE.Vector3();

export interface PhoneModelRigProps extends Omit<PhoneBenchSceneProps, 'glbUrl' | 'manifest'> {
  gltfRoot: THREE.Group;
  manifest: I518ManifestV1;
  onKeyPointerActiveChange?: (active: boolean) => void;
}

/**
 * 手机 3D 装配与交互核心：管理 B6 材质校准、静态壳体合批、零重渲染 LCD 纹理直通与实体按键按压。
 */
export function PhoneModelRig({
  gltfRoot,
  manifest,
  variant,
  quality,
  backlight,
  keypadLed = 0,
  vibrator = false,
  screenPowered = true,
  showKeyHints = false,
  latestFrame,
  subscribeFrames,
  activePressedKeys,
  onKeyInteraction,
  onHoveredKeyChange,
  onKeyPointerActiveChange,
  onMetrics,
  onFrameRendered,
  benchmarkSpin,
}: PhoneModelRigProps) {
  const { gl, scene, invalidate } = useThree();
  const vibGroupRef = useRef<THREE.Group>(null);
  const matHandleRef = useRef<AppliedMaterialsHandle | null>(null);
  const keyTargets = useMemo(() => buildKeyTargets(gltfRoot, manifest, variant), [gltfRoot, manifest, variant]);
  const pressedPointerKeys = useRef(new Map<number, { semanticKey: string; keyId: I518KeyId }>());
  const fpsTrackerRef = useRef<FpsMetricsTracker | null>(null);
  const lastHoveredSemanticRef = useRef<string | null>(null);
  const onFrameRenderedRef = useRef(onFrameRendered);
  const onMetricsRef = useRef(onMetrics);
  const latestVisualPropsRef = useRef({ quality, backlight, keypadLed, screenPowered });

  useLayoutEffect(() => {
    latestVisualPropsRef.current = { quality, backlight, keypadLed, screenPowered };
  }, [quality, backlight, keypadLed, screenPowered]);

  useEffect(() => {
    onFrameRenderedRef.current = onFrameRendered;
  }, [onFrameRendered]);

  useEffect(() => {
    onMetricsRef.current = onMetrics;
  }, [onMetrics]);

  const lcdController = useMemo(() => new LcdTextureController(manifest.screen.uvFlipY), [manifest.screen.uvFlipY]);

  const setCursorHover = (semanticKey: string | null) => {
    if (lastHoveredSemanticRef.current !== semanticKey) {
      lastHoveredSemanticRef.current = semanticKey;
      onHoveredKeyChange?.(semanticKey);
      if (typeof document !== 'undefined') {
        document.body.style.cursor = semanticKey ? 'pointer' : 'auto';
      }
    }
  };

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'auto';
      }
      fpsTrackerRef.current?.dispose(gl);
    };
  }, [gl]);

  // Why: 必须在 useLayoutEffect 中于浏览器首次 Paint / rAF 前同步完成材质校准、静态合批与协调器注册，
  // 防止未校准且黑白双变体同时可见的原始 GLB 抢先渲染上屏并触发双倍着色器编译。
  useLayoutEffect(() => {
    const initial = latestVisualPropsRef.current;
    const coordinator = getSceneCoordinator(scene);
    const handle = initializePhoneModelInScene({
      gltfRoot,
      manifest,
      gl,
      scene,
      lcdController,
      quality: initial.quality,
      backlight: initial.backlight,
      keypadLed: initial.keypadLed,
      screenPowered: initial.screenPowered,
      onFrameCommitted: (renderer, usedFastPath) => {
        if (!fpsTrackerRef.current) {
          fpsTrackerRef.current = new FpsMetricsTracker();
        }
        fpsTrackerRef.current.recordFrame(renderer, onMetricsRef.current, usedFastPath, {
          drawCalls: coordinator.lastFrameDrawCalls,
          triangles: coordinator.lastFrameTriangles,
        });
      },
    });
    matHandleRef.current = handle;

    if (gltfRoot.userData.bbkVariantSynced) {
      invalidate();
    }

    return () => {
      hideUnpreparedPhoneRoot(gltfRoot);
      if (coordinator.phoneRoot === gltfRoot) {
        coordinator.phoneRoot = null;
        coordinator.activeScreenMesh = null;
        coordinator.activeScreenBezelMesh = null;
        coordinator.activeFrontGlassMesh = null;
        coordinator.flushLcdTexture = null;
        coordinator.setUltraTransmissionMode = null;
        coordinator.onFrameCommitted = null;
      }
    };
  }, [gltfRoot, gl, lcdController, manifest, scene, invalidate]);

  useLayoutEffect(() => {
    fpsTrackerRef.current?.reset();
    matHandleRef.current?.setQuality(quality);
    const coordinator = getSceneCoordinator(scene);
    coordinator.ultraTransmissionActive = quality === 'ultra';
    coordinator.motionStableFrames = 1;
    coordinator.markShadowDirty();
    invalidate();
  }, [quality, scene, invalidate]);

  useLayoutEffect(() => {
    matHandleRef.current?.setBacklight(backlight);
    const coordinator = getSceneCoordinator(scene);
    coordinator.markLcdDirty();
    invalidate();
  }, [backlight, scene, invalidate]);

  useLayoutEffect(() => {
    matHandleRef.current?.setKeypadLed(keypadLed);
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  }, [keypadLed, scene, invalidate]);

  useLayoutEffect(() => {
    matHandleRef.current?.setScreenPowered(screenPowered);
    if (!screenPowered) {
      lcdController.clearToStandby();
    }
    const coordinator = getSceneCoordinator(scene);
    coordinator.markLcdDirty();
    invalidate();
  }, [screenPowered, lcdController, scene, invalidate]);

  useEffect(() => {
    return () => lcdController.dispose();
  }, [lcdController]);

  // 切换白机/黑机：同步可见性、释放隐藏变体独占贴图显存、更新快路径屏幕/内腔/前玻璃索引并显形机模
  useLayoutEffect(() => {
    syncPhoneVariantInScene({ gltfRoot, manifest, variant, scene });
    invalidate();
  }, [gltfRoot, manifest, variant, scene, invalidate]);

  const applyIncomingFrame = useCallback(
    (frame: EmuFrameEvent) => {
      if (lcdController.updateRgb24Frame(frame.pixels, frame.width, frame.height, frame.roiX, frame.roiY)) {
        // Why: 仅标记 lcdDirty 而不置脏舞台底图，使静止状态走 3~4 Draw Calls 的 LCD 局部合成快路径。
        getSceneCoordinator(scene).markLcdDirty();
        invalidate();
        const cb = onFrameRenderedRef.current;
        if (cb) {
          requestAnimationFrame(() => {
            cb(performance.now());
          });
        }
      }
    },
    [lcdController, scene, invalidate],
  );

  // 零 React 重渲染帧直通订阅
  useEffect(() => {
    if (!subscribeFrames) return;
    return subscribeFrames(applyIncomingFrame);
  }, [subscribeFrames, applyIncomingFrame]);

  // 兼容旧版 prop 传帧路径
  useEffect(() => {
    if (!latestFrame) return;
    applyIncomingFrame(latestFrame);
  }, [latestFrame, applyIncomingFrame]);

  useEffect(() => {
    const releaseAllPointers = () => {
      if (pressedPointerKeys.current.size === 0) return;
      for (const [, prev] of pressedPointerKeys.current) {
        onKeyInteraction(prev.semanticKey, false);
      }
      pressedPointerKeys.current.clear();
      onKeyPointerActiveChange?.(false);
      getSceneCoordinator(scene).markStageDirty(false);
      invalidate();
    };
    window.addEventListener('pointerup', releaseAllPointers);
    window.addEventListener('pointercancel', releaseAllPointers);
    window.addEventListener('blur', releaseAllPointers);
    return () => {
      window.removeEventListener('pointerup', releaseAllPointers);
      window.removeEventListener('pointercancel', releaseAllPointers);
      window.removeEventListener('blur', releaseAllPointers);
    };
  }, [onKeyInteraction, onKeyPointerActiveChange, scene, invalidate]);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, Math.max(0.001, delta));
    const coordinator = getSceneCoordinator(state.scene);
    const grp = vibGroupRef.current;
    let bodyMoved = false;

    if (grp) {
      if (benchmarkSpin) {
        grp.rotation.y += dt * 0.85;
        bodyMoved = true;
      } else if (Math.abs(grp.rotation.y) > 0.0005) {
        grp.rotation.y = THREE.MathUtils.lerp(grp.rotation.y, 0, 0.15);
        bodyMoved = true;
        state.invalidate();
      } else if (grp.rotation.y !== 0) {
        grp.rotation.y = 0;
        bodyMoved = true;
      }

      if (vibrator) {
        const t = state.clock.elapsedTime;
        grp.position.x = CENTER_PIVOT_OFFSET[0] + Math.sin(t * 95) * 0.00032;
        grp.position.y = CENTER_PIVOT_OFFSET[1] + Math.cos(t * 115) * 0.00022;
        grp.rotation.z = Math.sin(t * 80) * 0.008;
        bodyMoved = true;
        state.invalidate();
      } else if (
        Math.abs(grp.position.x - CENTER_PIVOT_OFFSET[0]) > 1e-5 ||
        Math.abs(grp.position.y - CENTER_PIVOT_OFFSET[1]) > 1e-5 ||
        Math.abs(grp.rotation.z) > 1e-4
      ) {
        grp.position.x = THREE.MathUtils.lerp(grp.position.x, CENTER_PIVOT_OFFSET[0], 0.35);
        grp.position.y = THREE.MathUtils.lerp(grp.position.y, CENTER_PIVOT_OFFSET[1], 0.35);
        grp.rotation.z = THREE.MathUtils.lerp(grp.rotation.z, 0, 0.35);
        bodyMoved = true;
        state.invalidate();
      }
    }

    const anyAnimating = stepKeyAnimations(keyTargets.list, pressedPointerKeys.current, activePressedKeys);
    if (anyAnimating) {
      state.invalidate();
    }

    // Why: 机身整体旋转/震动需刷新 ShadowMap；单个按键仅 0.21mm 微动且 CrystalCap 不投射阴影，仅刷新舞台即可。
    coordinator.isBodyAnimating = bodyMoved;
    if (bodyMoved) {
      coordinator.markStageDirty(true);
    } else if (anyAnimating) {
      coordinator.markStageDirty(false);
    }

    // 根据相机距离与视角倾角按需启停 LCD Mipmap（正面特写关闭全链 generateMipmap，远距/斜角开启各向异性 Mipmap）
    const camPos = state.camera.position;
    const camDist = camPos.distanceTo(PHONE_CENTER_WORLD);
    tempCamDir.subVectors(camPos, PHONE_CENTER_WORLD).normalize();
    const needLcdMipmap = camDist > 0.36 || Math.abs(tempCamDir.z) < 0.62;
    lcdController.setMipmapEnabled(needLcdMipmap);
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    // Why: Three.js Raycaster 不会跳过 `visible === false` 的隐藏变体子树（如隐藏的黑机节点）或合批前原网格，
    // 必须先放行不可见交点，仅在命中首个真正可见的机身网格后再调用 stopPropagation 阻断背面穿透；
    // R3F 的 stopPropagation 仅作用于 3D 射线冒泡，不会阻断 CameraControls 绑定在 canvas 上的原生 DOM 拖拽旋转。
    if (!isObjectEffectivelyVisible(e.object)) return;
    e.stopPropagation();
    const target = resolveVisibleKeyTarget(keyTargets, e.object, gltfRoot, e.ray.direction, e.intersections);
    if (!target) return;
    const semanticKey = resolveSemanticKeyFromHit(target, e.object, e.point);
    pressedPointerKeys.current.set(e.pointerId, { semanticKey, keyId: target.keyId });
    onKeyPointerActiveChange?.(true);
    onKeyInteraction(semanticKey, true);
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  };

  const releasePointer = (e: ThreeEvent<PointerEvent>) => {
    const prev = pressedPointerKeys.current.get(e.pointerId);
    if (!prev) return;
    pressedPointerKeys.current.delete(e.pointerId);
    onKeyPointerActiveChange?.(pressedPointerKeys.current.size > 0);
    onKeyInteraction(prev.semanticKey, false);
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    // Why: 同样先跳过隐藏变体/合批隐藏网格，仅在首个可见网格处阻断射线穿透，避免鼠标穿过后盖触发正面按键光标。
    if (!isObjectEffectivelyVisible(e.object)) return;
    e.stopPropagation();
    const target = resolveVisibleKeyTarget(keyTargets, e.object, gltfRoot, e.ray.direction, e.intersections);
    if (!target) {
      setCursorHover(null);
      return;
    }
    const semanticKey = resolveSemanticKeyFromHit(target, e.object, e.point);
    setCursorHover(semanticKey);
  };

  const handlePointerOut = () => {
    setCursorHover(null);
  };

  return (
    <group position={I518_PHONE_POSES.studio.position} rotation={I518_PHONE_POSES.studio.rotation}>
      <group
        ref={vibGroupRef}
        position={CENTER_PIVOT_OFFSET}
        onPointerDown={handlePointerDown}
        onPointerUp={releasePointer}
        onPointerMove={handlePointerMove}
        onPointerOut={handlePointerOut}
      >
        <primitive object={gltfRoot} />
        <KeyHintOverlay visible={showKeyHints} targets={keyTargets.list} />
      </group>
    </group>
  );
}
