import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CameraControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { I518_CAMERA_PRESETS, type I518CameraPresetName, type I518InspectPreset } from '@bbk-cappuccino/device-i518';
import type { SceneMode } from '@/types';

export interface PhoneCameraRigProps {
  sceneMode: SceneMode;
  cameraPreset?: I518InspectPreset;
  cameraViewNonce?: number;
  pointerLockedByKey: boolean;
  isHoveringKeyRef: React.RefObject<boolean>;
  onEnterInspectByDrag?: () => void;
  onDoubleClickToggle?: () => void;
}

function resolveCameraPresetName(sceneMode: SceneMode, cameraPreset?: I518InspectPreset): I518CameraPresetName {
  if (sceneMode === 'use' || sceneMode === 'onboarding') {
    return 'use';
  }
  return cameraPreset ?? 'inspect';
}

/**
 * 基于 `CameraControls` 的棚拍相机控制器（支持 Use 正面操作视角与 Inspect 360° 自由检视及焦距平滑渐变）。
 * // Why: 拖拽机身时自动切入自由环绕并抑制自动回弹，双击空白处或按 F 一键回正至 Use 棚拍视角。
 */
export function PhoneCameraRig({
  sceneMode,
  cameraPreset,
  cameraViewNonce = 0,
  pointerLockedByKey,
  isHoveringKeyRef,
  onEnterInspectByDrag,
  onDoubleClickToggle,
}: PhoneCameraRigProps) {
  const controlsRef = useRef<CameraControls | null>(null);
  const { gl, invalidate } = useThree();
  const suppressNextAutoMoveRef = useRef(false);
  const initializedRef = useRef(false);
  const dragStartAnglesRef = useRef<{ azimuth: number; polar: number } | null>(null);
  const targetFovRef = useRef<number>(34);

  const presetName = resolveCameraPresetName(sceneMode, cameraPreset);
  const preset = I518_CAMERA_PRESETS[presetName];
  const transitionKey = `${sceneMode}:${presetName}:${cameraViewNonce}`;

  useEffect(() => {
    targetFovRef.current = preset.fov;
    invalidate();
  }, [preset.fov, invalidate]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !transitionKey) return;

    if (suppressNextAutoMoveRef.current) {
      suppressNextAutoMoveRef.current = false;
      return;
    }

    const animate = initializedRef.current;
    initializedRef.current = true;
    void controls.setLookAt(
      preset.position[0],
      preset.position[1],
      preset.position[2],
      preset.target[0],
      preset.target[1],
      preset.target[2],
      animate,
    );
  }, [transitionKey, preset]);

  useEffect(() => {
    if (!onDoubleClickToggle) return;
    const dom = gl.domElement;
    const onDoubleClick = () => {
      if (isHoveringKeyRef.current) return;
      onDoubleClickToggle();
    };
    dom.addEventListener('dblclick', onDoubleClick);
    return () => {
      dom.removeEventListener('dblclick', onDoubleClick);
    };
  }, [gl, isHoveringKeyRef, onDoubleClickToggle]);

  useFrame((state, delta) => {
    const cam = state.camera;
    if (!(cam instanceof THREE.PerspectiveCamera)) return;
    const diff = Math.abs(cam.fov - targetFovRef.current);
    if (diff > 0.02) {
      cam.fov = THREE.MathUtils.damp(cam.fov, targetFovRef.current, 9, Math.min(0.05, delta));
      cam.updateProjectionMatrix();
      state.invalidate();
    } else if (diff > 0) {
      cam.fov = targetFovRef.current;
      cam.updateProjectionMatrix();
    }
  });

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      enabled={!pointerLockedByKey}
      minDistance={0.075}
      maxDistance={0.75}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI * 0.92}
      smoothTime={0.28}
      draggingSmoothTime={0.09}
      onControlStart={() => {
        const c = controlsRef.current;
        if (!c || sceneMode !== 'use') {
          dragStartAnglesRef.current = null;
          return;
        }
        dragStartAnglesRef.current = { azimuth: c.azimuthAngle, polar: c.polarAngle };
      }}
      onControl={() => {
        const c = controlsRef.current;
        const start = dragStartAnglesRef.current;
        if (!c || !start || sceneMode !== 'use') return;
        const delta = Math.abs(c.azimuthAngle - start.azimuth) + Math.abs(c.polarAngle - start.polar);
        if (delta > 0.045) {
          dragStartAnglesRef.current = null;
          // Why: 用户手动拖拽机身进入自由环绕时标记跳过下一次自动归位，保持拖拽手感连续不回弹。
          suppressNextAutoMoveRef.current = true;
          onEnterInspectByDrag?.();
        }
      }}
      onControlEnd={() => {
        dragStartAnglesRef.current = null;
      }}
    />
  );
}
