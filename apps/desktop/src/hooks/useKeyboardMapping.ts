import { useEffect } from 'react';
import { mapKeyboardEvent } from '@bbk-cappuccino/device-i518';

/**
 * 绑定全局键盘事件并转发至模拟器按键语义，窗口失焦时主动全键释放。
 * // Why: 用户按住按键期间切换窗口或触发 Alt+Tab 会丢失 `keyup`，失焦统一释放可防止卡键。
 */
export function useKeyboardMapping(
  onKeyInteraction: (semanticKey: string, down: boolean) => void,
  onReleaseAllKeys: () => void,
): void {
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.repeat) return;
      const mapped = mapKeyboardEvent(ev);
      if (!mapped) return;
      ev.preventDefault();
      onKeyInteraction(mapped, true);
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      const mapped = mapKeyboardEvent(ev);
      if (!mapped) return;
      ev.preventDefault();
      onKeyInteraction(mapped, false);
    };
    const onBlur = () => {
      onReleaseAllKeys();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onKeyInteraction, onReleaseAllKeys]);
}
