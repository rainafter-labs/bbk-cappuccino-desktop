import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { refreshGlassBackdrops } from '@bbk-cappuccino/ui';
import { commands } from '@/bindings';
import { resolveEffectiveTheme, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { ResolvedTheme } from '@/types';

function normalizeResolvedTheme(raw: string | undefined | null): ResolvedTheme | null {
  if (raw === 'dark' || raw === 'light') return raw;
  return null;
}

/**
 * 跨平台主题同步 Hook：
 * - 冷启动通过 Rust XDG Portal / GIO / 原生窗口主题与 `matchMedia` 校准初始深浅色；
 * - 运行期监听 Tauri `system-theme-changed` 事件与浏览器媒体查询，实现三平台（含 Linux X11/Wayland）热切换；
 * - 统一驱动 `<html class="dark">`、`color-scheme`、窗口原生标题栏与 Liquid Glass 背景重绘。
 */
export function useThemeSync(isTauriEnv: boolean): ResolvedTheme {
  const themePref = useAppStore((s) => s.theme);
  const systemTheme = useAppStore((s) => s.systemTheme);
  const setSystemTheme = useAppStore((s) => s.setSystemTheme);
  const runtimeSystemTheme = useEmulatorStore((s) => s.runtimeInfo?.systemTheme);

  // 冷启动：拿到 RuntimeInfo 中的权威系统主题立即同步
  useEffect(() => {
    const parsed = normalizeResolvedTheme(runtimeSystemTheme);
    if (parsed) {
      setSystemTheme(parsed);
    }
  }, [runtimeSystemTheme, setSystemTheme]);

  // 运行期监听浏览器 matchMedia 与 Tauri 原生/Linux XDG Portal 热切换事件
  useEffect(() => {
    let disposed = false;
    let unlistenNative: (() => void) | null = null;

    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const onMediaChange = (event: MediaQueryListEvent) => {
      // Why: 在非 Tauri 浏览器环境直接跟随 matchMedia；Tauri 桌面端以 Rust 后端探测与事件为准，
      // 避免 Linux WebKitGTK 与 XDG Portal 状态不一致时互相覆盖。
      if (!isTauriEnv) {
        setSystemTheme(event.matches ? 'dark' : 'light');
      }
    };
    mq?.addEventListener('change', onMediaChange);

    if (isTauriEnv) {
      void commands
        .getSystemTheme()
        .then((raw) => {
          const parsed = normalizeResolvedTheme(raw);
          if (!disposed && parsed) {
            setSystemTheme(parsed);
          }
        })
        .catch(() => {});

      void listen<string>('system-theme-changed', (event) => {
        const parsed = normalizeResolvedTheme(event.payload);
        if (!disposed && parsed) {
          setSystemTheme(parsed);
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
      mq?.removeEventListener('change', onMediaChange);
      unlistenNative?.();
    };
  }, [isTauriEnv, setSystemTheme]);

  const resolvedTheme = resolveEffectiveTheme(themePref, systemTheme);

  // 将解析结果应用至 DOM 根节点、Liquid Glass 表面以及原生窗口标题栏
  useEffect(() => {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.toggle('dark', resolvedTheme === 'dark');
      root.dataset.theme = resolvedTheme;
      root.style.colorScheme = resolvedTheme;
    }
    if (isTauriEnv) {
      void commands.setWindowTheme(themePref).catch(() => {});
    }
    refreshGlassBackdrops();
    const rafId = window.requestAnimationFrame(() => {
      refreshGlassBackdrops();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [resolvedTheme, themePref, isTauriEnv]);

  return resolvedTheme;
}
