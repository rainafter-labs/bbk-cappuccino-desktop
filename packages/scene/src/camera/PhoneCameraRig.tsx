import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CameraControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { I518_CAMERA_PRESETS, type I518CameraPresetName, type I518InspectPreset } from '@bbk-cappuccino/device-i518';
import type { SceneMode } from '@/types';

export interface PhoneCameraRigProps {
  sceneMode: SceneMode;
  hasDesk: boolean;
  cameraPreset?: I518InspectPreset;
  cameraViewNonce?: number;
  pointerLockedByKey: boolean;
  isHoveringKeyRef: React.RefObject<boolean>;
  onEnterInspectByDrag?: () => void;
  onDoubleClickToggle?: () => void;
}

function resolveCameraPresetName(
  sceneMode: SceneMode,
  hasDesk: boolean,
  cameraPreset?: I518InspectPreset,
): I518CameraPresetName {
  if (sceneMode === 'panel' || sceneMode === 'form2d') {
    return hasDesk ? 'panel' : 'use';
  }
  if (sceneMode === 'desk' || sceneMode === 'onboarding') {
    return hasDesk ? 'desk' : 'use';
  }
  if (sceneMode === 'use') {
    return 'use';
  }
  return cameraPreset ?? 'inspect';
}

/**
 * 基于 `CameraControls` 的全场景镜头状态机控制器（支持 Desk / Use / Inspect / Panel / Form2D 平滑变焦与焦距渐变）。
 * // Why: 使用 `CameraControls` 接管平滑 `setLookAt` 与阻尼，按下实体 3D 按键或拖拉台灯时临时锁定拖拽，避免镜头意外甩飞。
 */
export function PhoneCameraRig({
  sceneMode,
  hasDesk,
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
  const targetFovRef = useRef<number>(42);

  const presetName = resolveCameraPresetName(sceneMode, hasDesk, cameraPreset);
  const preset = I518_CAMERA_PRESETS[presetName];
  const transitionKey = `${sceneMode}:${presetName}:${cameraViewNonce}:${hasDesk ? 'desk' : 'nodk'}`;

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

    // Why: 无书桌兼容模式下机身中心仍位于 [0, 0, 0]，减去 held 偏移维持与 P0/P1 一致构图。
    const offsetY = hasDesk || sceneMode === 'panel' || sceneMode === 'desk' ? 0 : -0.145;
    const offsetZ = hasDesk || sceneMode === 'panel' || sceneMode === 'desk' ? 0 : -0.14;

    const animate = initializedRef.current;
    initializedRef.current = true;
    void controls.setLookAt(
      preset.position[0],
      preset.position[1] + offsetY,
      preset.position[2] + offsetZ,
      preset.target[0],
      preset.target[1] + offsetY,
      preset.target[2] + offsetZ,
      animate,
    );
  }, [transitionKey, preset, hasDesk, sceneMode]);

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

  const maxDist = sceneMode === 'desk' || sceneMode === 'panel' ? 1.45 : 0.72;
  const maxPolar = hasDesk ? Math.PI * 0.495 : Math.PI * 0.92;
  const controlsEnabled = !pointerLockedByKey && sceneMode !== 'form2d';

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      enabled={controlsEnabled}
      minDistance={0.07}
      maxDistance={maxDist}
      minPolarAngle={0.14}
      maxPolarAngle={maxPolar}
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
