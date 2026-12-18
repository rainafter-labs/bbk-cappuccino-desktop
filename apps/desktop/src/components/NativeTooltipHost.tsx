import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { detectIsMac, formatShortcutHint } from '@/hooks/useNativeAppGuard';

interface AnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
}

interface TooltipState {
  id: number;
  text: string;
  shortcut?: string;
  anchorRect: AnchorRect;
  left: number;
  top: number;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const SHOW_DELAY_MS = 420;
const EDGE_PADDING_PX = 12;
const GAP_PX = 8;
const DEFAULT_TIP_WIDTH = 96;
const DEFAULT_TIP_HEIGHT = 30;

/**
 * 判断悬停目标是否属于已展开的弹出层触发器（如菜单/音量面板按钮），
 * 避免展开状态下指针微动再次弹出悬浮提示与已打开浮层重叠。
 */
export function shouldSuppressTooltipTarget(el: Pick<Element, 'getAttribute' | 'hasAttribute'>): boolean {
  return el.getAttribute('aria-expanded') === 'true' || el.hasAttribute('data-open');
}

/**
 * 基于锚点矩形与气泡真实尺寸计算视口安全区内的定位坐标（左边界与顶边界）。
 */
export function resolveTooltipPosition(
  anchorRect: AnchorRect,
  tipSize: { width: number; height: number } = { width: DEFAULT_TIP_WIDTH, height: DEFAULT_TIP_HEIGHT },
  viewport: { width: number; height: number } = {
    width: typeof window !== 'undefined' ? window.innerWidth || 1024 : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight || 720 : 720,
  },
): { left: number; top: number } {
  const vw = viewport.width || 1024;
  const vh = viewport.height || 720;
  const tipWidth = Math.max(0, tipSize.width);
  const tipHeight = Math.max(0, tipSize.height);

  const rawLeft = anchorRect.left + anchorRect.width / 2 - tipWidth / 2;
  const maxLeft = Math.max(EDGE_PADDING_PX, vw - EDGE_PADDING_PX - tipWidth);
  const left = Math.round(Math.max(EDGE_PADDING_PX, Math.min(maxLeft, rawLeft)));

  const bottomTop = anchorRect.bottom + GAP_PX;
  const fitsBottom = bottomTop + tipHeight + EDGE_PADDING_PX <= vh;
  const rawTop = fitsBottom ? bottomTop : anchorRect.top - GAP_PX - tipHeight;
  const maxTop = Math.max(EDGE_PADDING_PX, vh - EDGE_PADDING_PX - tipHeight);
  const top = Math.round(Math.max(EDGE_PADDING_PX, Math.min(maxTop, rawTop)));

  return { left, top };
}

function readAnchorRect(el: HTMLElement): AnchorRect {
  const rect = el.getBoundingClientRect();
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
  };
}

function promoteTooltipPopover(el: HTMLElement): void {
  if (typeof el.showPopover !== 'function') return;
  try {
    // Why: 若气泡已处于 Top Layer，先关闭再重新打开可确保其始终压在最新打开的 Dialog / Menu / Popover 之上。
    if (el.matches?.(':popover-open') && typeof el.hidePopover === 'function') {
      el.hidePopover();
    }
    el.showPopover();
  } catch {
    // 不支持或节点已断开时静默回退至高 z-index 固定定位层
  }
}

function dismissTooltipPopover(el: HTMLElement): void {
  if (typeof el.hidePopover !== 'function') return;
  try {
    if (el.matches?.(':popover-open')) {
      el.hidePopover();
    }
  } catch {
    // 节点已脱离文档时忽略清理异常
  }
}

/**
 * 全局单例原生毛玻璃悬浮提示层：
 * // Why: 通过 `data-native-tooltip` 属性委托而非包裹子元素，可在零侵入 Liquid Glass ButtonGroup
 * // 嵌套结构的前提下，彻底替代样式陈旧且暴露网页特征的浏览器原生 HTML `title` 气泡；
 * // 同时通过 `document.body` Portal + 原生 `popover="manual"` Top Layer 渲染，确保不会被
 * // `GlassDialog` / `GlassMenu` / `GlassPopover` 等 Top Layer 浮层遮挡。
 */
export function NativeTooltipHost() {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const isMac = detectIsMac();
    let activeTarget: HTMLElement | null = null;
    let timerId: number | null = null;
    let seq = 0;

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
      if (!text || shouldSuppressTooltipTarget(el)) {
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
        if (!el.isConnected || activeTarget !== el || shouldSuppressTooltipTarget(el)) return;
        const anchorRect = readAnchorRect(el);
        const pos = resolveTooltipPosition(anchorRect);
        setTip({ id: ++seq, text, shortcut, anchorRect, left: pos.left, top: pos.top });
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

    const onToggle = (ev: Event) => {
      const target = ev.target;
      if (!(target instanceof Element)) return;
      // Why: 忽略 tooltip 自身（含已卸载旧节点的异步 toggle）以及 @ui-sdk 持久通知层（ToastRegion）
      // 因重排顶层而触发的 toggle，仅在外部 Dialog / Menu / Popover 开关导致界面状态切换时收起残留提示。
      if (target.hasAttribute('data-native-tooltip-host') || target.closest('[data-slot="toast-region"]')) return;
      hide();
    };

    window.addEventListener('pointerover', onPointerOver, true);
    window.addEventListener('pointerout', onPointerOut, true);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    document.addEventListener('toggle', onToggle, true);

    return () => {
      clearTimer();
      window.removeEventListener('pointerover', onPointerOver, true);
      window.removeEventListener('pointerout', onPointerOut, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('blur', hide);
      document.removeEventListener('toggle', onToggle, true);
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    const el = tipRef.current;
    if (!tip || !el) return;

    promoteTooltipPopover(el);

    // Why: 在首帧绘制前读取不受动画 scale 影响的自然布局宽高，重新钳制至视口安全区内，
    // 防止长路径、仓库 URL 或边角按钮的悬浮提示溢出窗口边缘。
    const rect = el.getBoundingClientRect();
    const measuredWidth = el.offsetWidth || rect.width || DEFAULT_TIP_WIDTH;
    const measuredHeight = el.offsetHeight || rect.height || DEFAULT_TIP_HEIGHT;
    const clamped = resolveTooltipPosition(tip.anchorRect, { width: measuredWidth, height: measuredHeight });
    el.style.left = `${clamped.left}px`;
    el.style.top = `${clamped.top}px`;

    return () => {
      dismissTooltipPopover(el);
    };
  }, [tip]);

  if (!tip) return null;

  const content = (
    <div
      ref={tipRef}
      key={tip.id}
      popover="manual"
      data-native-tooltip-host=""
      data-glass-skip=""
      role="tooltip"
      aria-hidden="true"
      className="native-tooltip"
      style={{ left: `${tip.left}px`, top: `${tip.top}px` }}
    >
      <span>{tip.text}</span>
      {tip.shortcut && <kbd className="native-tooltip-kbd">{tip.shortcut}</kbd>}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
