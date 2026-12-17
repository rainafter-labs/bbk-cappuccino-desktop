import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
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

  it('blocks wheel zoom and non-canvas multi-touch gestures while keeping 3D canvas controls intact', () => {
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
    expect(shouldBlockMultiTouch({ touches: { length: 2 }, target: canvasTarget as unknown as EventTarget })).toBe(
      false,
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
});
