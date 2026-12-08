import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import type { I518KeyId, I518ManifestV1 } from '@bbk-cappuccino/device-i518';
import {
  applyVariantVisibility,
  buildKeyTargets,
  type KeyTargetsCollection,
  resolveSemanticKeyFromHit,
  stepKeyAnimations,
} from '@/interaction/keypadHit';
import { type AppliedMaterialsHandle, calibrateI518Materials } from '@/materials/i518Materials';
import { LcdTextureController } from '@/materials/lcdTexture';
import { FpsMetricsTracker } from '@/metrics/fpsTracker';
import type { PhoneBenchSceneProps } from '@/types';

export interface PhoneModelRigProps extends Omit<PhoneBenchSceneProps, 'glbUrl' | 'manifest'> {
  gltfRoot: THREE.Group;
  manifest: I518ManifestV1;
}

/**
 * 手机 3D 装配与交互核心：管理 B6 材质校准、LCD 动态纹理同步、实体按键按压动画与指针拾取。
 */
export function PhoneModelRig({
  gltfRoot,
  manifest,
  variant,
  quality,
  backlight,
  latestFrame,
  activePressedKeys,
  onKeyInteraction,
  onMetrics,
  onFrameRendered,
  benchmarkSpin,
}: PhoneModelRigProps) {
  const { gl, invalidate } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const matHandleRef = useRef<AppliedMaterialsHandle | null>(null);
  const keyTargetsRef = useRef<KeyTargetsCollection>({ byMesh: new Map(), list: [] });
  const pressedPointerKeys = useRef(new Map<number, { semanticKey: string; keyId: I518KeyId }>());
  const fpsTrackerRef = useRef<FpsMetricsTracker | null>(null);

  const lcdController = useMemo(() => new LcdTextureController(manifest.screen.uvFlipY), [manifest.screen.uvFlipY]);

  // 校准导入的 GLTF 材质并挂载 LCD DataTexture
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
    return () => lcdController.dispose();
  }, [lcdController]);

  // 根据当前配色切换根节点显隐并建立 16 组按键目标索引
  useEffect(() => {
    applyVariantVisibility(gltfRoot, manifest, variant);
    keyTargetsRef.current = buildKeyTargets(gltfRoot, manifest, variant);
    invalidate();
  }, [gltfRoot, manifest, variant, invalidate]);

  // 模拟器新帧到达时更新 GPU 纹理，并在下一动画帧回调延迟统计
  useEffect(() => {
    if (!latestFrame) return;
    if (lcdController.updateRgb24Frame(latestFrame.pixels, latestFrame.width, latestFrame.height)) {
      invalidate();
      requestAnimationFrame(() => {
        onFrameRendered?.(performance.now());
      });
    }
  }, [latestFrame, lcdController, invalidate, onFrameRendered]);

  useFrame((state, delta) => {
    if (benchmarkSpin && groupRef.current) {
      groupRef.current.rotation.y += delta * 0.85;
    } else if (groupRef.current && Math.abs(groupRef.current.rotation.y) > 0.0005) {
      groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, 0, 0.15);
    }

    const anyAnimating = stepKeyAnimations(keyTargetsRef.current.list, pressedPointerKeys.current, activePressedKeys);
    if (anyAnimating) {
      state.invalidate();
    }

    if (!fpsTrackerRef.current) {
      fpsTrackerRef.current = new FpsMetricsTracker();
    }
    fpsTrackerRef.current.recordFrame(state.gl, onMetrics);
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    const target = keyTargetsRef.current.byMesh.get(e.object);
    if (!target) return;
    e.stopPropagation();
    const semanticKey = resolveSemanticKeyFromHit(target, e.object, e.point);
    pressedPointerKeys.current.set(e.pointerId, { semanticKey, keyId: target.keyId });
    onKeyInteraction(semanticKey, true);
    invalidate();
  };

  const releasePointer = (e: ThreeEvent<PointerEvent>) => {
    const prev = pressedPointerKeys.current.get(e.pointerId);
    if (!prev) return;
    pressedPointerKeys.current.delete(e.pointerId);
    onKeyInteraction(prev.semanticKey, false);
    invalidate();
  };

  // 向下微调机身位置使其在默认视角中居中呈现
  return (
    <group
      ref={groupRef}
      position={[0, -0.056, 0]}
      onPointerDown={handlePointerDown}
      onPointerUp={releasePointer}
      onPointerLeave={releasePointer}
    >
      <primitive object={gltfRoot} />
    </group>
  );
}
