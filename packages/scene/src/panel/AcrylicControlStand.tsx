import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Container } from '@react-three/uikit';
import { useThree } from '@react-three/fiber';
import type { QualityTier } from '@/materials/i518Materials';
import { AcrylicPanelEnvTabs } from '@/panel/AcrylicPanelEnvTabs';
import { AcrylicButton, AcrylicLabel, AcrylicTabBar } from '@/panel/AcrylicPanelPrimitives';
import { AcrylicPanelPrimaryTabs } from '@/panel/AcrylicPanelPrimaryTabs';
import type { AcrylicPanelTab, DeskInteractiveState, SceneMode, ScenePanelActions, ScreenRect } from '@/types';

export interface AcrylicControlStandProps {
  anchor: THREE.Object3D | null;
  sceneMode: SceneMode;
  activeTab: AcrylicPanelTab;
  locale: 'zh-CN' | 'en-US';
  quality: QualityTier;
  state: DeskInteractiveState;
  actions: ScenePanelActions;
  onPanelScreenRect?: (rect: ScreenRect | null) => void;
}

const PANEL_WIDTH_METERS = 0.232;
const PANEL_HEIGHT_METERS = 0.16;
const PANEL_PIXEL_SIZE = 0.00046;

/** 计算亚克力板在当前相机屏幕上的外接像素矩形，供桌面壳 2D DOM 表单执行 FLIP 过渡 */
function projectAnchorScreenRect(
  group: THREE.Object3D,
  camera: THREE.Camera,
  size: { width: number; height: number },
): ScreenRect | null {
  group.updateWorldMatrix(true, false);
  const hw = PANEL_WIDTH_METERS * 0.5;
  const hh = PANEL_HEIGHT_METERS * 0.5;
  const corners = [
    new THREE.Vector3(-hw, -hh, 0),
    new THREE.Vector3(hw, -hh, 0),
    new THREE.Vector3(hw, hh, 0),
    new THREE.Vector3(-hw, hh, 0),
  ];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    c.applyMatrix4(group.matrixWorld).project(camera);
    const sx = (c.x * 0.5 + 0.5) * size.width;
    const sy = (-c.y * 0.5 + 0.5) * size.height;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 24 || h < 24) {
    return null;
  }
  return { left: minX, top: minY, width: w, height: h };
}

/**
 * 挂载在 `Desk_AcrylicPanel_Anchor` 上的 `@react-three/uikit` 磨砂亚克力 3D 控制立牌。
 * // Why: 与 `Desk_AcrylicStand_Plate` 局部 `+Z` 拉开 2 mm 间隙防 Z-fighting，并整组豁免 GTAO 避免透明面板变黑。
 */
export function AcrylicControlStand({
  anchor,
  sceneMode,
  activeTab,
  locale,
  quality,
  state,
  actions,
  onPanelScreenRect,
}: AcrylicControlStandProps) {
  const { camera, size, invalidate } = useThree();
  const standGroupRef = useRef<THREE.Group>(null);
  const isZh = locale === 'zh-CN';

  // 同步亚克力立牌到 GLB 导出的 `Desk_AcrylicPanel_Anchor` 世界姿态
  useEffect(() => {
    const grp = standGroupRef.current;
    if (!grp || !anchor) return;
    anchor.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    anchor.matrixWorld.decompose(pos, quat, scl);
    const forward = new THREE.Vector3(0, 0, 0.0022).applyQuaternion(quat);
    grp.position.copy(pos).add(forward);
    grp.quaternion.copy(quat);
    invalidate();
  }, [anchor, invalidate]);

  // 每次切换到 panel 或准备打开 form2d 时，采集最新的立牌屏幕投影矩形
  useEffect(() => {
    if (!onPanelScreenRect) return;
    const grp = standGroupRef.current;
    if (!grp || !anchor || (sceneMode !== 'panel' && sceneMode !== 'form2d')) {
      return;
    }
    const timer = window.setTimeout(() => {
      onPanelScreenRect(projectAnchorScreenRect(grp, camera, size));
    }, 45);
    return () => window.clearTimeout(timer);
  }, [anchor, sceneMode, camera, size, onPanelScreenRect]);

  if (!anchor) {
    return null;
  }

  return (
    <group ref={standGroupRef} userData={{ bbkExcludeFromGtao: true }}>
      <Container
        sizeX={PANEL_WIDTH_METERS}
        sizeY={PANEL_HEIGHT_METERS}
        pixelSize={PANEL_PIXEL_SIZE}
        panelMaterialClass="glass"
        backgroundColor="#162030"
        opacity={sceneMode === 'form2d' ? 0.35 : 0.88}
        borderColor="#8cb4e6"
        borderWidth={1.5}
        borderRadius={16}
        padding={14}
        flexDirection="column"
        justifyContent="space-between"
        gap={10}
        depthWrite={false}
        onClick={(ev) => {
          if (sceneMode !== 'panel') {
            ev?.stopPropagation?.();
            actions.onSelectPanelTab(activeTab);
          }
        }}
      >
        <Container flexDirection="column" gap={8}>
          <Container flexDirection="row" alignItems="center" justifyContent="space-between">
            <AcrylicLabel
              text={isZh ? 'BBK i518 控制立牌' : 'BBK i518 Desk Stand'}
              fontSize={15}
              color="#ffffff"
              fontWeight="bold"
            />
            {sceneMode === 'panel' && (
              <AcrylicButton label={isZh ? '返回' : 'Back'} fontSize={11} onClick={actions.onExitPanel} />
            )}
          </Container>

          <AcrylicTabBar activeTab={activeTab} locale={locale} onSelect={actions.onSelectPanelTab} />

          {activeTab === 'run' || activeTab === 'storage' || activeTab === 'camera' || activeTab === 'power' ? (
            <AcrylicPanelPrimaryTabs tab={activeTab} locale={locale} state={state} actions={actions} />
          ) : (
            <AcrylicPanelEnvTabs tab={activeTab} locale={locale} quality={quality} state={state} actions={actions} />
          )}
        </Container>

        <Container flexDirection="row" alignItems="center" justifyContent="space-between">
          <AcrylicLabel
            text={isZh ? 'Tab 切立牌 · 双击桌面归位' : 'Tab: Panel · DblClick Desk: Return'}
            fontSize={10}
            color="#8ea6ca"
          />
        </Container>
      </Container>
    </group>
  );
}
