import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { commands } from '@/bindings';

export type NativeShortcutAction =
  | { kind: 'allow' }
  | { kind: 'block' }
  | { kind: 'toggle_settings' }
  | { kind: 'focus_settings_search' }
  | { kind: 'toggle_fullscreen' }
  | { kind: 'quit_app' };

export interface NativeShortcutContext {
  settingsOpen: boolean;
  allowDevTools: boolean;
  isMac: boolean;
}

const ZOOM_KEYS = new Set(['+', '=', '-', '_', '0']);
const ZOOM_CODES = new Set(['Equal', 'Minus', 'Digit0', 'NumpadAdd', 'NumpadSubtract', 'Numpad0']);
const BLOCKED_BROWSER_KEYS = new Set([
  'F3',
  'F5',
  'F7',
  'BrowserBack',
  'BrowserForward',
  'BrowserRefresh',
  'BrowserSearch',
  'BrowserHome',
]);
const BLOCKED_CTRL_LETTER_KEYS = new Set(['r', 'p', 's', 'u', 'g', 'j', 'h', 'l', 'k', 'n', 't', 'w']);

/** 检测当前桌面宿主是否为 macOS，用于快捷键与标题栏安全区适配。 */
export function detectIsMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    navigator.userAgent ??
    '';
  return /mac/i.test(platform);
}

/** 格式化与平台一致的快捷键展示文案（macOS 使用 `⌘`，Linux/Windows 使用 `Ctrl+`）。 */
export function formatShortcutHint(shortcut: string, isMac = detectIsMac()): string {
  if (!isMac) return shortcut;
  return shortcut
    .replace(/Ctrl\+Shift\+/g, '⇧⌘')
    .replace(/Ctrl\+/g, '⌘')
    .replace(/Alt\+/g, '⌥');
}

/** 判断事件目标是否位于 3D 视口画布内。 */
export function isSceneCanvasTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; closest?: (selector: string) => Element | null };
  if ((el.tagName ?? '').toUpperCase() === 'CANVAS') {
    return Boolean(el.closest?.('.viewport-pane'));
  }
  return Boolean(el.closest?.('.viewport-pane canvas'));
}

/** 判定滚轮事件是否试图触发浏览器/WebView 整页缩放。 */
export function shouldBlockWheelZoom(ev: { ctrlKey?: boolean; metaKey?: boolean }): boolean {
  return Boolean(ev.ctrlKey || ev.metaKey);
}

/**
 * 判定多指触摸是否需要拦截其默认 `TouchEvent` 行为。
 * // Why: 3D 视口的 `camera-controls` 完全基于 `PointerEvent` 处理双指缩放/平移而不依赖 `TouchEvent`；
 * // 若在画布上放行未 `preventDefault()` 的双指 `touchstart`/`touchmove`，WebKitGTK 等内核会将其判定为未消费，
 * // 进而触发整页视觉视口缩放。因此任意区域的多指触摸一律阻止默认 `TouchEvent`，同时完整保留 3D 相机双指操控。
 */
export function shouldBlockMultiTouch(ev: { touches?: { length: number }; target?: EventTarget | null }): boolean {
  const count = ev.touches?.length ?? 0;
  return count >= 2;
}

/**
 * 统一裁决桌面原生快捷键与浏览器残留热键：
 * - 优先识别应用级原生快捷键（设置、搜索、全屏、退出）；
 * - 仅在开发态按需放行 DevTools 快捷键，正式版彻底屏蔽；
 * - 彻底屏蔽刷新、缩放、打印、保存网页、历史前进后退等浏览器行为。
 */
export function classifyNativeShortcut(
  ev: {
    key: string;
    code?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  },
  ctx: NativeShortcutContext,
): NativeShortcutAction {
  const mod = ctx.isMac ? Boolean(ev.metaKey) && !ev.ctrlKey : Boolean(ev.ctrlKey) && !ev.metaKey;
  const anyPrimaryMod = Boolean(ev.ctrlKey || ev.metaKey);
  const lowerKey = ev.key.toLowerCase();
  const code = ev.code ?? '';

  // 1. 原生桌面应用快捷键（macOS 全屏 Ctrl+Cmd+F 优先于单修饰键 Cmd+F）
  if (
    (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key === 'F11') ||
    (ctx.isMac && ev.ctrlKey && ev.metaKey && !ev.altKey && !ev.shiftKey && lowerKey === 'f')
  ) {
    return { kind: 'toggle_fullscreen' };
  }
  if (mod && !ev.altKey && !ev.shiftKey && (ev.key === ',' || code === 'Comma')) {
    return { kind: 'toggle_settings' };
  }
  if (mod && !ev.altKey && !ev.shiftKey && lowerKey === 'f') {
    return ctx.settingsOpen ? { kind: 'focus_settings_search' } : { kind: 'block' };
  }
  if (mod && !ev.altKey && !ev.shiftKey && lowerKey === 'q') {
    return { kind: 'quit_app' };
  }

  // 2. 开发者工具快捷键（开发态放行、正式版彻底屏蔽）
  const isDevToolsShortcut =
    ev.key === 'F12' ||
    (anyPrimaryMod && ev.shiftKey && (lowerKey === 'i' || lowerKey === 'j' || lowerKey === 'c')) ||
    (ctx.isMac && ev.metaKey && ev.altKey && (lowerKey === 'i' || lowerKey === 'j' || lowerKey === 'c'));
  if (isDevToolsShortcut) {
    return ctx.allowDevTools ? { kind: 'allow' } : { kind: 'block' };
  }

  // 3. 禁止网页缩放快捷键
  if (anyPrimaryMod && (ZOOM_KEYS.has(ev.key) || ZOOM_CODES.has(code))) {
    return { kind: 'block' };
  }

  // 4. 禁止浏览器刷新、打印、保存、查看源码、历史前进/后退等网页快捷键
  if (BLOCKED_BROWSER_KEYS.has(ev.key)) {
    return { kind: 'block' };
  }
  if (anyPrimaryMod && !ev.altKey && BLOCKED_CTRL_LETTER_KEYS.has(lowerKey)) {
    return { kind: 'block' };
  }
  if (ev.altKey && !anyPrimaryMod && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
    return { kind: 'block' };
  }

  return { kind: 'allow' };
}

export interface UseNativeAppGuardOptions {
  isTauriEnv: boolean;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onFocusSettingsSearch: () => void;
}

/**
 * 桌面壳全局原生行为守卫：
 * - 屏蔽网页右键菜单、双指/滚轮整页缩放、幽灵拖拽、中键自动滚屏与浏览器快捷键；
 * - 接管原生桌面快捷键（设置、设置内搜索、全屏、退出）；
 * - 同步窗口激活/失焦态（`data-window-focused`）并在首帧就绪后通知 Rust 显示主窗口消除白屏。
 */
export function useNativeAppGuard({
  isTauriEnv,
  settingsOpen,
  onToggleSettings,
  onFocusSettingsSearch,
}: UseNativeAppGuardOptions): void {
  // 1. 写入平台标识，供 macOS Overlay 标题栏安全区与快捷键展示适配
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.platform = detectIsMac() ? 'macos' : 'desktop';
  }, []);

  // 2. 首帧完成挂载与主题应用后显示主窗口，彻底消除冷启动白屏
  useEffect(() => {
    if (!isTauriEnv) return;
    let cancelled = false;
    const raf1 = window.requestAnimationFrame(() => {
      const raf2 = window.requestAnimationFrame(() => {
        if (!cancelled) {
          void commands.showMainWindow().catch(() => {});
        }
      });
      return () => window.cancelAnimationFrame(raf2);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
    };
  }, [isTauriEnv]);

  // 3. 窗口聚焦 / 失焦弱化态同步
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const setFocused = (focused: boolean) => {
      document.documentElement.dataset.windowFocused = focused ? 'true' : 'false';
    };
    setFocused(typeof document.hasFocus === 'function' ? document.hasFocus() : true);

    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    let disposed = false;
    let unlistenNative: (() => void) | null = null;
    if (isTauriEnv) {
      void listen<boolean>('window-focus-changed', (event) => {
        if (!disposed) {
          setFocused(Boolean(event.payload));
        }
      })
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlistenNative = fn;
          }
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unlistenNative?.();
    };
  }, [isTauriEnv]);

  // 4. 阻止所有网页交互破绽（右键菜单、缩放、拖拽、中键滚屏）
  useEffect(() => {
    const onContextMenu = (ev: MouseEvent) => {
      ev.preventDefault();
    };

    const onWheel = (ev: WheelEvent) => {
      if (shouldBlockWheelZoom(ev)) {
        ev.preventDefault();
      }
    };

    const onGesture = (ev: Event) => {
      ev.preventDefault();
    };

    const onTouch = (ev: TouchEvent) => {
      if (shouldBlockMultiTouch(ev)) {
        ev.preventDefault();
      }
    };

    const onDragEvent = (ev: DragEvent) => {
      ev.preventDefault();
    };

    const onMouseDown = (ev: MouseEvent) => {
      // Why: 屏蔽鼠标中键按下，防止 Linux/Windows WebView 弹出浏览器十字自动滚屏光标。
      if (ev.button === 1) {
        ev.preventDefault();
      }
    };

    const onAuxClick = (ev: MouseEvent) => {
      if (ev.button === 1) {
        ev.preventDefault();
      }
    };

    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('gesturestart', onGesture, { capture: true, passive: false } as AddEventListenerOptions);
    window.addEventListener('gesturechange', onGesture, { capture: true, passive: false } as AddEventListenerOptions);
    window.addEventListener('gestureend', onGesture, { capture: true, passive: false } as AddEventListenerOptions);
    window.addEventListener('touchstart', onTouch, { capture: true, passive: false });
    window.addEventListener('touchmove', onTouch, { capture: true, passive: false });
    window.addEventListener('dragstart', onDragEvent, true);
    window.addEventListener('dragover', onDragEvent, true);
    window.addEventListener('drop', onDragEvent, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('auxclick', onAuxClick, true);

    return () => {
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('gesturestart', onGesture, true);
      window.removeEventListener('gesturechange', onGesture, true);
      window.removeEventListener('gestureend', onGesture, true);
      window.removeEventListener('touchstart', onTouch, true);
      window.removeEventListener('touchmove', onTouch, true);
      window.removeEventListener('dragstart', onDragEvent, true);
      window.removeEventListener('dragover', onDragEvent, true);
      window.removeEventListener('drop', onDragEvent, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('auxclick', onAuxClick, true);
    };
  }, []);

  // 5. 捕获阶段统一裁决原生快捷键与浏览器残留热键
  useEffect(() => {
    const isMac = detectIsMac();
    const allowDevTools = Boolean(import.meta.env.DEV);

    const onKeyDown = (ev: KeyboardEvent) => {
      const action = classifyNativeShortcut(ev, {
        settingsOpen,
        allowDevTools,
        isMac,
      });
      if (action.kind === 'allow') return;

      ev.preventDefault();
      ev.stopPropagation();

      if (action.kind === 'toggle_settings') {
        onToggleSettings();
      } else if (action.kind === 'focus_settings_search') {
        onFocusSettingsSearch();
      } else if (action.kind === 'toggle_fullscreen' && isTauriEnv) {
        void commands.toggleFullscreen().catch(() => {});
      } else if (action.kind === 'quit_app' && isTauriEnv) {
        void commands.appQuit().catch(() => {});
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isTauriEnv, settingsOpen, onToggleSettings, onFocusSettingsSearch]);
}
