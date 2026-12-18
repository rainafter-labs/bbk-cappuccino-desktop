import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveTooltipPosition, shouldSuppressTooltipTarget } from '@/components/NativeTooltipHost';
import { TopControlBar } from '@/components/TopControlBar';
import {
  classifyNativeShortcut,
  formatShortcutHint,
  isSceneCanvasTarget,
  shouldBlockMultiTouch,
  shouldBlockWheelZoom,
} from '@/hooks/useNativeAppGuard';

describe('useNativeAppGuard: 原生应用防网页破绽与快捷键裁决', () => {
  it('routes native desktop shortcuts cleanly across Linux/Windows and macOS', () => {
    const winCtx = { settingsOpen: false, allowDevTools: false, isMac: false };
    const macCtx = { settingsOpen: true, allowDevTools: false, isMac: true };

    expect(classifyNativeShortcut({ key: ',', ctrlKey: true }, winCtx)).toEqual({ kind: 'toggle_settings' });
    expect(classifyNativeShortcut({ key: ',', metaKey: true }, macCtx)).toEqual({ kind: 'toggle_settings' });

    // 设置未打开时拦截 Ctrl+F 避免弹出浏览器查找栏；设置打开时转为聚焦设置搜索框
    expect(classifyNativeShortcut({ key: 'f', ctrlKey: true }, winCtx)).toEqual({ kind: 'block' });
    expect(classifyNativeShortcut({ key: 'f', ctrlKey: true }, { ...winCtx, settingsOpen: true })).toEqual({
      kind: 'focus_settings_search',
    });
    expect(classifyNativeShortcut({ key: 'f', metaKey: true }, macCtx)).toEqual({
      kind: 'focus_settings_search',
    });

    expect(classifyNativeShortcut({ key: 'F11' }, winCtx)).toEqual({ kind: 'toggle_fullscreen' });
    expect(classifyNativeShortcut({ key: 'f', ctrlKey: true, metaKey: true }, macCtx)).toEqual({
      kind: 'toggle_fullscreen',
    });

    expect(classifyNativeShortcut({ key: 'q', ctrlKey: true }, winCtx)).toEqual({ kind: 'quit_app' });
    expect(classifyNativeShortcut({ key: 'q', metaKey: true }, macCtx)).toEqual({ kind: 'quit_app' });
  });

  it('blocks browser zoom, reload, print, save, and navigation hotkeys while preserving text editing shortcuts', () => {
    const prodCtx = { settingsOpen: false, allowDevTools: false, isMac: false };

    const blocked = [
      { key: '+', ctrlKey: true },
      { key: '=', ctrlKey: true, code: 'Equal' },
      { key: '-', ctrlKey: true, code: 'Minus' },
      { key: '0', ctrlKey: true, code: 'Digit0' },
      { key: '+', ctrlKey: true, code: 'NumpadAdd' },
      { key: 'F5' },
      { key: 'F3' },
      { key: 'F7' },
      { key: 'BrowserBack' },
      { key: 'r', ctrlKey: true },
      { key: 'p', ctrlKey: true },
      { key: 's', ctrlKey: true },
      { key: 'u', ctrlKey: true },
      { key: 'ArrowLeft', altKey: true },
      { key: 'ArrowRight', altKey: true },
    ];
    for (const ev of blocked) {
      expect(classifyNativeShortcut(ev, prodCtx)).toEqual({ kind: 'block' });
    }

    // 保留输入框常用复制粘贴撤销快捷键
    for (const key of ['c', 'v', 'x', 'a', 'z', 'y']) {
      expect(classifyNativeShortcut({ key, ctrlKey: true }, prodCtx)).toEqual({ kind: 'allow' });
    }
  });

  it('allows DevTools shortcuts only in development mode and blocks them in release builds', () => {
    const devCtx = { settingsOpen: false, allowDevTools: true, isMac: false };
    const prodCtx = { settingsOpen: false, allowDevTools: false, isMac: false };
    const macProdCtx = { settingsOpen: false, allowDevTools: false, isMac: true };

    expect(classifyNativeShortcut({ key: 'F12' }, devCtx)).toEqual({ kind: 'allow' });
    expect(classifyNativeShortcut({ key: 'I', ctrlKey: true, shiftKey: true }, devCtx)).toEqual({ kind: 'allow' });

    expect(classifyNativeShortcut({ key: 'F12' }, prodCtx)).toEqual({ kind: 'block' });
    expect(classifyNativeShortcut({ key: 'I', ctrlKey: true, shiftKey: true }, prodCtx)).toEqual({ kind: 'block' });
    expect(classifyNativeShortcut({ key: 'J', ctrlKey: true, shiftKey: true }, prodCtx)).toEqual({ kind: 'block' });
    expect(classifyNativeShortcut({ key: 'i', metaKey: true, altKey: true }, macProdCtx)).toEqual({ kind: 'block' });
  });

  it('blocks wheel zoom and all multi-touch TouchEvents to prevent WebView pinch-zoom while allowing single-touch', () => {
    expect(shouldBlockWheelZoom({ ctrlKey: true })).toBe(true);
    expect(shouldBlockWheelZoom({ metaKey: true })).toBe(true);
    expect(shouldBlockWheelZoom({ ctrlKey: false, metaKey: false })).toBe(false);

    const canvasTarget = {
      tagName: 'CANVAS',
      closest: (sel: string) => (sel === '.viewport-pane' ? ({} as Element) : null),
    };
    const settingsTarget = {
      tagName: 'DIV',
      closest: () => null,
    };

    expect(isSceneCanvasTarget(canvasTarget as unknown as EventTarget)).toBe(true);
    expect(isSceneCanvasTarget(settingsTarget as unknown as EventTarget)).toBe(false);

    expect(shouldBlockMultiTouch({ touches: { length: 1 }, target: settingsTarget as unknown as EventTarget })).toBe(
      false,
    );
    expect(shouldBlockMultiTouch({ touches: { length: 1 }, target: canvasTarget as unknown as EventTarget })).toBe(
      false,
    );
    // 3D 画布由 camera-controls 通过 PointerEvent 处理双指相机缩放，此处仍需阻止默认 TouchEvent 避免 WebView 整页缩放
    expect(shouldBlockMultiTouch({ touches: { length: 2 }, target: canvasTarget as unknown as EventTarget })).toBe(
      true,
    );
    expect(shouldBlockMultiTouch({ touches: { length: 2 }, target: settingsTarget as unknown as EventTarget })).toBe(
      true,
    );
  });

  it('formats platform shortcut badges and replaces browser native title tooltips in TopControlBar', () => {
    expect(formatShortcutHint('Ctrl+,', false)).toBe('Ctrl+,');
    expect(formatShortcutHint('Ctrl+,', true)).toBe('⌘,');
    expect(formatShortcutHint('Ctrl+Shift+I', true)).toBe('⇧⌘I');

    const html = renderToStaticMarkup(
      createElement(TopControlBar, {
        onPowerOrBoot: () => {},
        onRunControl: () => {},
        onSetSpeed: () => {},
        onScreenshot: () => {},
      }),
    );

    expect(html).not.toContain(' title="');
    expect(html).toContain('data-native-tooltip=');
    expect(html).toContain('data-native-shortcut="Ctrl+,"');
  });

  it('clamps tooltip coordinates inside viewport bounds for wide labels, corner buttons, and bottom edges', () => {
    const viewport = { width: 1000, height: 700 };

    // 右上角按钮（如设置关闭按钮或工具栏设置按钮）配宽气泡时应钳制在右安全边距内，不溢出裁切
    const rightCorner = resolveTooltipPosition(
      { left: 944, right: 984, top: 16, bottom: 56, width: 40 },
      { width: 160, height: 30 },
      viewport,
    );
    expect(rightCorner).toEqual({ left: 828, top: 64 });

    // 设置页内超长路径/仓库 URL 气泡靠近左边缘时应钳制在左安全边距内
    const leftLong = resolveTooltipPosition(
      { left: 20, right: 120, top: 200, bottom: 244, width: 100 },
      { width: 320, height: 30 },
      viewport,
    );
    expect(leftLong).toEqual({ left: 12, top: 252 });

    // 底部空间不足时应自动翻转至目标上方
    const nearBottom = resolveTooltipPosition(
      { left: 450, right: 550, top: 650, bottom: 684, width: 100 },
      { width: 140, height: 30 },
      viewport,
    );
    expect(nearBottom).toEqual({ left: 430, top: 612 });
  });

  it('suppresses native tooltips on expanded popup triggers to avoid overlapping open menus or popovers', () => {
    const makeEl = (attrs: Record<string, string>) => ({
      getAttribute: (name: string) => attrs[name] ?? null,
      hasAttribute: (name: string) => name in attrs,
    });

    expect(shouldSuppressTooltipTarget(makeEl({ 'aria-expanded': 'false' }))).toBe(false);
    expect(shouldSuppressTooltipTarget(makeEl({ 'aria-expanded': 'true' }))).toBe(true);
    expect(shouldSuppressTooltipTarget(makeEl({ 'data-open': '' }))).toBe(true);
  });
});
