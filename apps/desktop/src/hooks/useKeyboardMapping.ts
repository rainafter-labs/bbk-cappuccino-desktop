import { useEffect } from 'react';
import { DEFAULT_CODE_KEY_MAP, type I518SemanticKey, mapKeyboardEvent } from '@bbk-cappuccino/device-i518';

export type ClassifiedKeyDownAction =
  | { kind: 'ignore' }
  | { kind: 'alt_on' }
  | { kind: 'toggle_camera' }
  | { kind: 'emu_key'; semanticKey: string };

/**
 * 判断 DOM 目标元素是否为文本编辑控件（输入框/文本域/下拉框/可编辑区）。
 * // Why: 当用户正在对话框或路径输入栏输入文字时，必须禁止截获字母与数字按键，避免误操作手机或吞掉 IME 输入。
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = (el.tagName ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

/**
 * 依据焦点状态、弹窗开关与自定义键位映射判定 `keydown` 分发动作（纯函数，便于单测验证）。
 */
export function classifyKeyDown(
  ev: {
    code: string;
    key?: string;
    repeat?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
  },
  enabled: boolean,
  activeElement: EventTarget | null,
  options?: {
    codeMap?: Readonly<Record<string, I518SemanticKey>>;
  },
): ClassifiedKeyDownAction {
  if (!enabled || isEditableElement(activeElement)) {
    return { kind: 'ignore' };
  }
  if (ev.key === 'Alt' || ev.code === 'AltLeft' || ev.code === 'AltRight') {
    return { kind: 'alt_on' };
  }
  if (ev.repeat) {
    return { kind: 'ignore' };
  }
  const noMod = !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey;
  if (noMod && ev.code === 'KeyF') {
    return { kind: 'toggle_camera' };
  }
  const mapped = mapKeyboardEvent(ev, options?.codeMap ?? DEFAULT_CODE_KEY_MAP);
  if (!mapped) {
    return { kind: 'ignore' };
  }
  return { kind: 'emu_key', semanticKey: mapped };
}

export interface UseKeyboardMappingOptions {
  enabled: boolean;
  codeMap?: Readonly<Record<string, I518SemanticKey>>;
  onKeyInteraction: (semanticKey: string, down: boolean) => void;
  onReleaseAllKeys: () => void;
  onAltHintsChange: (active: boolean) => void;
  onToggleCamera: () => void;
}

/**
 * 绑定全局键盘事件并转发至模拟器按键语义，同时管理焦点隔离、Alt 键位提示与 F 切换使用/检视视角。
 */
export function useKeyboardMapping({
  enabled,
  codeMap = DEFAULT_CODE_KEY_MAP,
  onKeyInteraction,
  onReleaseAllKeys,
  onAltHintsChange,
  onToggleCamera,
}: UseKeyboardMappingOptions): void {
  useEffect(() => {
    if (!enabled) {
      onReleaseAllKeys();
      onAltHintsChange(false);
    }
  }, [enabled, onReleaseAllKeys, onAltHintsChange]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const action = classifyKeyDown(ev, enabled, document.activeElement, { codeMap });
      if (action.kind === 'ignore') return;
      if (action.kind === 'alt_on') {
        onAltHintsChange(true);
        return;
      }
      if (action.kind === 'toggle_camera') {
        ev.preventDefault();
        onToggleCamera();
        return;
      }
      ev.preventDefault();
      onKeyInteraction(action.semanticKey, true);
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.key === 'Alt' || ev.code === 'AltLeft' || ev.code === 'AltRight') {
        onAltHintsChange(false);
        return;
      }
      if (!enabled || isEditableElement(document.activeElement)) return;
      const mapped = mapKeyboardEvent(ev, codeMap);
      if (!mapped) return;
      ev.preventDefault();
      onKeyInteraction(mapped, false);
    };

    const onBlur = () => {
      onReleaseAllKeys();
      onAltHintsChange(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [enabled, codeMap, onKeyInteraction, onReleaseAllKeys, onAltHintsChange, onToggleCamera]);
}
