import { useEffect, useState } from 'react';
import { detectIsMac, formatShortcutHint } from '@/hooks/useNativeAppGuard';

interface TooltipState {
  text: string;
  shortcut?: string;
  left: number;
  top: number;
}

const SHOW_DELAY_MS = 420;
const EDGE_PADDING_PX = 12;
const GAP_PX = 8;

function resolveTooltipPosition(rect: DOMRect): { left: number; top: number } {
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 720;
  const rawCenter = rect.left + rect.width / 2;
  const left = Math.max(EDGE_PADDING_PX + 48, Math.min(vw - EDGE_PADDING_PX - 48, rawCenter));
  const preferBottom = rect.bottom + GAP_PX + 34 <= vh;
  const top = preferBottom ? rect.bottom + GAP_PX : Math.max(EDGE_PADDING_PX, rect.top - GAP_PX - 30);
  return { left, top };
}

/**
 * 全局单例原生毛玻璃悬浮提示层：
 * // Why: 通过 `data-native-tooltip` 属性委托而非包裹子元素，可在零侵入 Liquid Glass ButtonGroup
 * // 嵌套结构的前提下，彻底替代样式陈旧且暴露网页特征的浏览器原生 HTML `title` 气泡。
 */
export function NativeTooltipHost() {
  const [tip, setTip] = useState<TooltipState | null>(null);

  useEffect(() => {
    const isMac = detectIsMac();
    let activeTarget: HTMLElement | null = null;
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const hide = () => {
      clearTimer();
      activeTarget = null;
      setTip(null);
    };

    const scheduleShow = (el: HTMLElement) => {
      const text = el.getAttribute('data-native-tooltip')?.trim();
      if (!text) {
        hide();
        return;
      }
      if (activeTarget === el) return;
      clearTimer();
      activeTarget = el;
      const rawShortcut = el.getAttribute('data-native-shortcut')?.trim() || undefined;
      const shortcut = rawShortcut ? formatShortcutHint(rawShortcut, isMac) : undefined;

      timerId = window.setTimeout(() => {
        timerId = null;
        if (!el.isConnected || activeTarget !== el) return;
        const pos = resolveTooltipPosition(el.getBoundingClientRect());
        setTip({ text, shortcut, left: pos.left, top: pos.top });
      }, SHOW_DELAY_MS);
    };

    const onPointerOver = (ev: PointerEvent) => {
      if (ev.pointerType === 'touch') return;
      const target = (ev.target as Element | null)?.closest?.<HTMLElement>('[data-native-tooltip]') ?? null;
      if (!target) {
        hide();
        return;
      }
      scheduleShow(target);
    };

    const onPointerOut = (ev: PointerEvent) => {
      if (!activeTarget) return;
      const related = ev.relatedTarget as Node | null;
      if (related && activeTarget.contains(related)) return;
      hide();
    };

    window.addEventListener('pointerover', onPointerOver, true);
    window.addEventListener('pointerout', onPointerOut, true);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);

    return () => {
      clearTimer();
      window.removeEventListener('pointerover', onPointerOver, true);
      window.removeEventListener('pointerout', onPointerOut, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      role="tooltip"
      aria-hidden="true"
      className="native-tooltip"
      style={{ left: `${tip.left}px`, top: `${tip.top}px` }}
    >
      <span>{tip.text}</span>
      {tip.shortcut && <kbd className="native-tooltip-kbd">{tip.shortcut}</kbd>}
    </div>
  );
}
