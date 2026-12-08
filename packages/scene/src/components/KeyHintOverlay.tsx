import { Html } from '@react-three/drei';
import type { I518KeyId } from '@bbk-cappuccino/device-i518';
import type { KeyTarget } from '@/types';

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

  return (
    <group>
      {targets.map((target) => (
        <Html
          key={target.keyId}
          center
          position={[target.hintLocalPos.x, target.hintLocalPos.y, target.hintLocalPos.z + 0.0045]}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          <span
            style={{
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
            }}
          >
            {KEY_HINT_LABELS[target.keyId]}
          </span>
        </Html>
      ))}
    </group>
  );
}
