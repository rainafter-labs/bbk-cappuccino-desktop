import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { I518_PHONE_POSES, type I518KeyId, type I518ManifestV1 } from '@bbk-cappuccino/device-i518';
import { KeyHintOverlay } from '@/components/KeyHintOverlay';
import {
  applyVariantVisibility,
  buildKeyTargets,
  resolveSemanticKeyFromHit,
  stepKeyAnimations,
} from '@/interaction/keypadHit';
import { type AppliedMaterialsHandle, calibrateI518Materials } from '@/materials/i518Materials';
import { LcdTextureController } from '@/materials/lcdTexture';
import { FpsMetricsTracker } from '@/metrics/fpsTracker';
import type { PhoneBenchSceneProps } from '@/types';

// Why: i518 GLB 节点原点位于机身底面，向下偏移半高 -0.0565m 后外层定位组中心即严格对齐机身几何中心。
const CENTER_PIVOT_OFFSET: [number, number, number] = [0, -0.0565, 0];

export interface PhoneModelRigProps extends Omit<PhoneBenchSceneProps, 'glbUrl' | 'manifest'> {
  gltfRoot: THREE.Group;
  manifest: I518ManifestV1;
  isHoveringKeyRef: React.MutableRefObject<boolean>;
  onKeyPointerActiveChange?: (active: boolean) => void;
}

/**
 * 手机 3D 装配与交互核心：管理 B6 材质校准、LCD 动态纹理与着色器、振动与实体按键按压。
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
  activePressedKeys,
  onKeyInteraction,
  onHoveredKeyChange,
  onKeyPointerActiveChange,
  onMetrics,
  onFrameRendered,
  benchmarkSpin,
  isHoveringKeyRef,
}: PhoneModelRigProps) {
  const { gl, invalidate } = useThree();
  const vibGroupRef = useRef<THREE.Group>(null);
  const matHandleRef = useRef<AppliedMaterialsHandle | null>(null);
  const keyTargets = useMemo(() => buildKeyTargets(gltfRoot, manifest, variant), [gltfRoot, manifest, variant]);
  const pressedPointerKeys = useRef(new Map<number, { semanticKey: string; keyId: I518KeyId }>());
  const fpsTrackerRef = useRef<FpsMetricsTracker | null>(null);
  const lastHoveredSemanticRef = useRef<string | null>(null);

  const lcdController = useMemo(() => new LcdTextureController(manifest.screen.uvFlipY), [manifest.screen.uvFlipY]);

  const setCursorHover = (semanticKey: string | null) => {
    isHoveringKeyRef.current = semanticKey !== null;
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
    };
  }, []);

  useEffect(() => {
    const handle = calibrateI518Materials(gltfRoot, gl, lcdController.texture, 'high');
    matHandleRef.current = handle;
    invalidate();
  }, [gltfRoot, gl, lcdController, invalidate]);

  useEffect(() => {
    fpsTrackerRef.current?.reset();
    matHandleRef.current?.setQuality(quality);
    invalidate();
  }, [quality, invalidate]);

  useEffect(() => {
    matHandleRef.current?.setBacklight(backlight);
    invalidate();
  }, [backlight, invalidate]);

  useEffect(() => {
    matHandleRef.current?.setKeypadLed(keypadLed);
    invalidate();
  }, [keypadLed, invalidate]);

  useEffect(() => {
    matHandleRef.current?.setScreenPowered(screenPowered);
    if (!screenPowered) {
      lcdController.clearToStandby();
    }
    invalidate();
  }, [screenPowered, lcdController, invalidate]);

  useEffect(() => {
    return () => lcdController.dispose();
  }, [lcdController]);

  useEffect(() => {
    applyVariantVisibility(gltfRoot, manifest, variant);
    invalidate();
  }, [gltfRoot, manifest, variant, invalidate]);

  useEffect(() => {
    if (!latestFrame) return;
    if (
      lcdController.updateRgb24Frame(
        latestFrame.pixels,
        latestFrame.width,
        latestFrame.height,
        latestFrame.roiX,
        latestFrame.roiY,
      )
    ) {
      invalidate();
      requestAnimationFrame(() => {
        onFrameRendered?.(performance.now());
      });
    }
  }, [latestFrame, lcdController, invalidate, onFrameRendered]);

  useEffect(() => {
    const releaseAllPointers = () => {
      if (pressedPointerKeys.current.size === 0) return;
      for (const [, prev] of pressedPointerKeys.current) {
        onKeyInteraction(prev.semanticKey, false);
      }
      pressedPointerKeys.current.clear();
      onKeyPointerActiveChange?.(false);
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
  }, [onKeyInteraction, onKeyPointerActiveChange, invalidate]);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, Math.max(0.001, delta));
    const grp = vibGroupRef.current;
    if (grp) {
      if (benchmarkSpin) {
        grp.rotation.y += dt * 0.85;
      } else if (Math.abs(grp.rotation.y) > 0.0005) {
        grp.rotation.y = THREE.MathUtils.lerp(grp.rotation.y, 0, 0.15);
        state.invalidate();
      }

      if (vibrator) {
        const t = state.clock.elapsedTime;
        grp.position.x = CENTER_PIVOT_OFFSET[0] + Math.sin(t * 95) * 0.00032;
        grp.position.y = CENTER_PIVOT_OFFSET[1] + Math.cos(t * 115) * 0.00022;
        grp.rotation.z = Math.sin(t * 80) * 0.008;
        state.invalidate();
      } else if (
        Math.abs(grp.position.x - CENTER_PIVOT_OFFSET[0]) > 1e-5 ||
        Math.abs(grp.position.y - CENTER_PIVOT_OFFSET[1]) > 1e-5 ||
        Math.abs(grp.rotation.z) > 1e-4
      ) {
        grp.position.x = THREE.MathUtils.lerp(grp.position.x, CENTER_PIVOT_OFFSET[0], 0.35);
        grp.position.y = THREE.MathUtils.lerp(grp.position.y, CENTER_PIVOT_OFFSET[1], 0.35);
        grp.rotation.z = THREE.MathUtils.lerp(grp.rotation.z, 0, 0.35);
        state.invalidate();
      }
    }

    const anyAnimating = stepKeyAnimations(keyTargets.list, pressedPointerKeys.current, activePressedKeys);
    if (anyAnimating) {
      state.invalidate();
    }

    if (!fpsTrackerRef.current) {
      fpsTrackerRef.current = new FpsMetricsTracker();
    }
    fpsTrackerRef.current.recordFrame(state.gl, onMetrics);
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    const target = keyTargets.byMesh.get(e.object);
    if (!target) return;
    e.stopPropagation();
    const semanticKey = resolveSemanticKeyFromHit(target, e.object, e.point);
    pressedPointerKeys.current.set(e.pointerId, { semanticKey, keyId: target.keyId });
    onKeyPointerActiveChange?.(true);
    onKeyInteraction(semanticKey, true);
    invalidate();
  };

  const releasePointer = (e: ThreeEvent<PointerEvent>) => {
    const prev = pressedPointerKeys.current.get(e.pointerId);
    if (!prev) return;
    pressedPointerKeys.current.delete(e.pointerId);
    onKeyPointerActiveChange?.(pressedPointerKeys.current.size > 0);
    onKeyInteraction(prev.semanticKey, false);
    invalidate();
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    const target = keyTargets.byMesh.get(e.object);
    if (!target) {
      setCursorHover(null);
      return;
    }
    e.stopPropagation();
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
