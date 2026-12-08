import { type CSSProperties } from 'react';
import * as THREE from 'three';
import { Html } from '@react-three/drei';
import type { I518KeyId } from '@bbk-cappuccino/device-i518';
import type { KeyTarget } from '@/types';

/** 方向键外环上四个独立快捷键浮标的默认分布半径（5.9 mm，位于内径 3.93 mm 与外径 7.88 mm 正中） */
export const DPAD_HINT_RING_RADIUS_METERS = 0.0059;

const KEY_HINT_LABELS: Record<I518KeyId, string> = {
  OK: 'Enter',
  DPAD: '↑↓←→',
  SOFTKEY_L: 'Q / C',
  SOFTKEY_R: 'E / Esc',
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  STAR: '* / -',
  '0': '0',
  HASH: '# / =',
};

export interface KeyHintItem {
  id: string;
  label: string;
  position: [number, number, number];
}

const HINT_BADGE_STYLE: CSSProperties = {
  display: 'inline-block',
  padding: '2px 5px',
  borderRadius: '4px',
  background: 'rgba(18, 20, 26, 0.88)',
  border: '1px solid rgba(232, 162, 100, 0.65)',
  color: '#ffdfb8',
  fontSize: '10px',
  fontWeight: 600,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  whiteSpace: 'nowrap',
  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.45)',
};

const COMPACT_ARROW_BADGE_STYLE: CSSProperties = {
  ...HINT_BADGE_STYLE,
  padding: '1px 4px',
  lineHeight: 1.15,
};

function resolveDpadHintRingRadius(target: KeyTarget): number {
  const box = new THREE.Box3().setFromObject(target.capObj);
  if (box.isEmpty()) {
    return DPAD_HINT_RING_RADIUS_METERS;
  }
  const size = new THREE.Vector3();
  box.getSize(size);
  const candidate = Math.max(size.x, size.y) * 0.5 * 0.74;
  if (!Number.isFinite(candidate) || candidate <= 0) {
    return DPAD_HINT_RING_RADIUS_METERS;
  }
  return THREE.MathUtils.clamp(candidate, 0.0048, 0.0068);
}

/**
 * 将按键目标转换为快捷键提示浮标坐标；方向键环拆分为上下左右 4 个径向独立浮标，避免与中央 `Enter` 确认键重叠。
 */
export function buildKeyHintItems(targets: readonly KeyTarget[]): KeyHintItem[] {
  const items: KeyHintItem[] = [];
  for (const target of targets) {
    const cx = target.hintLocalPos.x;
    const cy = target.hintLocalPos.y;
    const cz = target.hintLocalPos.z + 0.0045;
    if (target.keyId === 'DPAD') {
      const r = resolveDpadHintRingRadius(target);
      items.push(
        { id: 'DPAD_UP', label: '↑', position: [cx, cy + r, cz] },
        { id: 'DPAD_DOWN', label: '↓', position: [cx, cy - r, cz] },
        { id: 'DPAD_LEFT', label: '←', position: [cx - r, cy, cz] },
        { id: 'DPAD_RIGHT', label: '→', position: [cx + r, cy, cz] },
      );
      continue;
    }
    items.push({
      id: target.keyId,
      label: KEY_HINT_LABELS[target.keyId],
      position: [cx, cy, cz],
    });
  }
  return items;
}

export interface KeyHintOverlayProps {
  visible: boolean;
  targets: readonly KeyTarget[];
}

/**
 * 按住 `Alt` 键时在 3D 实体键帽上方投影展示对应的 PC 快捷键浮标，纯展示不截获指针事件。
 */
export function KeyHintOverlay({ visible, targets }: KeyHintOverlayProps) {
  if (!visible || targets.length === 0) {
    return null;
  }

  const items = buildKeyHintItems(targets);

  return (
    <group>
      {items.map((item) => (
        <Html key={item.id} center position={item.position} style={{ pointerEvents: 'none', userSelect: 'none' }}>
          <span style={item.id.startsWith('DPAD_') ? COMPACT_ARROW_BADGE_STYLE : HINT_BADGE_STYLE}>{item.label}</span>
        </Html>
      ))}
    </group>
  );
}
