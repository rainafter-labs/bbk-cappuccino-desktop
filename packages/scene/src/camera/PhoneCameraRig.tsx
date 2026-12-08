import { useEffect, useRef } from 'react';
import { CameraControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { I518_CAMERA_PRESETS, type I518InspectPreset } from '@bbk-cappuccino/device-i518';
import type { CameraInteractionMode } from '@/types';

export interface PhoneCameraRigProps {
  cameraMode: CameraInteractionMode;
  cameraPreset?: I518InspectPreset;
  cameraViewNonce?: number;
  pointerLockedByKey: boolean;
  isHoveringKeyRef: React.RefObject<boolean>;
  onCameraModeChange?: (mode: CameraInteractionMode) => void;
}

/**
 * 基于 `CameraControls` 的 Use / Inspect 镜头状态机控制器。
 * // Why: 使用 `CameraControls` 接管平滑 `setLookAt` 补间与阻尼；在按下 3D 实体按键时临时锁定拖拽，避免手指点击时意外甩飞视角。
 */
export function PhoneCameraRig({
  cameraMode,
  cameraPreset,
  cameraViewNonce = 0,
  pointerLockedByKey,
  isHoveringKeyRef,
  onCameraModeChange,
}: PhoneCameraRigProps) {
  const controlsRef = useRef<CameraControls | null>(null);
  const { gl } = useThree();
  const suppressNextAutoMoveRef = useRef(false);
  const initializedRef = useRef(false);
  const dragStartAnglesRef = useRef<{ azimuth: number; polar: number } | null>(null);

  // 根据模式或预设变化执行平滑镜头过渡
  const transitionKey = `${cameraMode}:${cameraPreset ?? 'inspect'}:${cameraViewNonce}`;
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !transitionKey) return;

    if (suppressNextAutoMoveRef.current) {
      suppressNextAutoMoveRef.current = false;
      return;
    }

    const preset =
      cameraMode === 'use'
        ? I518_CAMERA_PRESETS.use
        : cameraPreset
          ? I518_CAMERA_PRESETS[cameraPreset]
          : I518_CAMERA_PRESETS.inspect;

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
  }, [transitionKey, cameraMode, cameraPreset]);

  // 双击空白处或非按键区时在 Use 与 Inspect 间快速切换（避免双击实体按键误触）
  useEffect(() => {
    const dom = gl.domElement;
    const onDoubleClick = () => {
      if (isHoveringKeyRef.current) return;
      onCameraModeChange?.(cameraMode === 'inspect' ? 'use' : 'inspect');
    };
    dom.addEventListener('dblclick', onDoubleClick);
    return () => {
      dom.removeEventListener('dblclick', onDoubleClick);
    };
  }, [gl, cameraMode, isHoveringKeyRef, onCameraModeChange]);

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      enabled={!pointerLockedByKey}
      minDistance={0.07}
      maxDistance={0.62}
      smoothTime={0.28}
      draggingSmoothTime={0.09}
      onControlStart={() => {
        const c = controlsRef.current;
        if (!c || cameraMode !== 'use') {
          dragStartAnglesRef.current = null;
          return;
        }
        dragStartAnglesRef.current = { azimuth: c.azimuthAngle, polar: c.polarAngle };
      }}
      onControl={() => {
        const c = controlsRef.current;
        const start = dragStartAnglesRef.current;
        if (!c || !start || cameraMode !== 'use') return;
        const delta = Math.abs(c.azimuthAngle - start.azimuth) + Math.abs(c.polarAngle - start.polar);
        if (delta > 0.045) {
          dragStartAnglesRef.current = null;
          // Why: 用户手动拖拽机身进入自由环绕时标记跳过下一次自动归位，保持拖拽手感连续不回弹。
          suppressNextAutoMoveRef.current = true;
          onCameraModeChange?.('inspect');
        }
      }}
      onControlEnd={() => {
        dragStartAnglesRef.current = null;
      }}
    />
  );
}
