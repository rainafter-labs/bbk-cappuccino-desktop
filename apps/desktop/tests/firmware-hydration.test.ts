import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands } from '@/bindings';
import { FirmwareSettingsSection } from '@/components/FirmwareSettingsSection';
import { MESSAGES, resolveLocale } from '@/i18n';
import { DEFAULT_APP_PREFS, prefsToSettingsDto } from '@/stores/prefsCodec';
import type * as AppStoreModule from '@/stores/useAppStore';
import { type AppStoreState, useAppStore } from '@/stores/useAppStore';

// Why: Node 无 DOM 环境下 `renderToStaticMarkup` 会通过 `useSyncExternalStore` 读取 Zustand 初始快照而非动态状态；
// 此处保留真实 `useAppStore` 全部方法与状态机，仅在渲染调用时直接从真实 `getState()` 读取当前切片。
vi.mock('@/stores/useAppStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AppStoreModule>();
  const bound = ((selector?: (s: AppStoreState) => unknown) => {
    const state = actual.useAppStore.getState();
    return selector ? selector(state) : state;
  }) as typeof actual.useAppStore;
  Object.assign(bound, actual.useAppStore);
  return {
    ...actual,
    useAppStore: bound,
    useResolvedLocale: () => {
      const state = actual.useAppStore.getState();
      return resolveLocale(state.locale, state.systemLocale);
    },
  };
});

describe('useAppStore hydration recovery and FirmwareSettingsSection compliance state', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...DEFAULT_APP_PREFS,
      locale: 'zh-CN',
      systemLocale: 'zh-CN',
      hydrated: false,
      hydrating: false,
      hydrateError: null,
      settingsOpen: true,
      settingsTab: 'firmware',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retries transient settingsGet failure once, deduplicates in-flight hydration, and recovers via force retry', async () => {
    const sampleSettings = {
      ...prefsToSettingsDto({
        ...DEFAULT_APP_PREFS,
        complianceAccepted: false,
        firmwareDir: '/tmp/recovered-fw',
      }),
      complianceAccepted: false,
      firmwareDir: '/tmp/recovered-fw',
      variant: 'White',
      quality: 'high',
      renderOptions: DEFAULT_APP_PREFS.renderOptions,
      cameraMode: 'use',
      lightingPreset: 'studio',
      studioBackdrop: true,
      showHudHint: true,
      gpuPreference: 'auto',
      keymapPreset: 'default',
      customKeymap: {},
      locale: 'zh-CN',
      theme: 'system',
      masterVolume: 0.85,
      muted: false,
      bootOptions: DEFAULT_APP_PREFS.bootOptions,
      powerEnv: DEFAULT_APP_PREFS.powerEnv,
    };

    const getSpy = vi
      .spyOn(commands, 'settingsGet')
      .mockRejectedValueOnce(new Error('ipc busy'))
      .mockResolvedValueOnce(sampleSettings);

    // 并发调用应共享同一单飞请求，并在瞬态失败后自动重试成功
    const [okA, okB] = await Promise.all([
      useAppStore.getState().ensureHydrated(true),
      useAppStore.getState().ensureHydrated(true),
    ]);
    expect(okA).toBe(true);
    expect(okB).toBe(true);
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().hydrated).toBe(true);
    expect(useAppStore.getState().hydrateError).toBeNull();
    expect(useAppStore.getState().firmwareDir).toBe('/tmp/recovered-fw');

    // 模拟水合连续失败后暴露错误，再由用户重试恢复
    useAppStore.setState({ hydrated: false, hydrating: false, hydrateError: null });
    getSpy
      .mockRejectedValueOnce(new Error('disk locked 1'))
      .mockRejectedValueOnce(new Error('disk locked 2'))
      .mockResolvedValueOnce(sampleSettings);

    const failedOk = await useAppStore.getState().ensureHydrated(true);
    expect(failedOk).toBe(false);
    expect(useAppStore.getState().hydrated).toBe(false);
    expect(useAppStore.getState().hydrateError).toContain('disk locked 2');

    const errorHtml = renderToStaticMarkup(
      createElement(FirmwareSettingsSection, {
        isTauriEnv: true,
        onBootFirmware: async () => {},
        onToggleSd: () => {},
        onPickSdDir: () => {},
        onClearSdDir: () => {},
      }),
    );
    expect(errorHtml).toContain(MESSAGES['zh-CN'].settingsLoadFailed);
    expect(errorHtml).toContain(MESSAGES['zh-CN'].retryBtn);

    const recoveredOk = await useAppStore.getState().ensureHydrated(true, { force: true });
    expect(recoveredOk).toBe(true);
    expect(useAppStore.getState().hydrated).toBe(true);
    expect(useAppStore.getState().hydrateError).toBeNull();
  });

  it('does not overwrite persisted settings while unhydrated, and returns to compliance checkbox after clearing firmwareDir', () => {
    const updateSpy = vi.spyOn(commands, 'settingsUpdate').mockResolvedValue({
      ...DEFAULT_APP_PREFS,
      complianceAccepted: false,
      firmwareDir: null,
    });

    // 未水合阶段更新状态不应落盘覆写
    useAppStore.getState().updatePrefs({ muted: true }, true);
    expect(updateSpy).not.toHaveBeenCalled();

    // 水合为已选固件 + 已同意合规态
    useAppStore.getState().hydrate({
      firmwareDir: '/tmp/my-fw',
      complianceAccepted: true,
      locale: 'zh-CN',
    });

    const acceptedHtml = renderToStaticMarkup(
      createElement(FirmwareSettingsSection, {
        isTauriEnv: true,
        onBootFirmware: async () => {},
        onToggleSd: () => {},
        onPickSdDir: () => {},
        onClearSdDir: () => {},
      }),
    );
    expect(acceptedHtml).toContain(MESSAGES['zh-CN'].complianceFooterAccepted);
    expect(acceptedHtml).not.toContain(MESSAGES['zh-CN'].complianceCheck);

    // 调用真实清除动作应同时清空固件目录并撤回合规同意，重新展示未勾选的合规确认框
    useAppStore.getState().clearFirmwareDir();
    expect(useAppStore.getState().firmwareDir).toBeNull();
    expect(useAppStore.getState().complianceAccepted).toBe(false);

    const clearedHtml = renderToStaticMarkup(
      createElement(FirmwareSettingsSection, {
        isTauriEnv: true,
        onBootFirmware: async () => {},
        onToggleSd: () => {},
        onPickSdDir: () => {},
        onClearSdDir: () => {},
      }),
    );
    expect(clearedHtml).toContain(MESSAGES['zh-CN'].complianceCheck);
    expect(clearedHtml).not.toContain(MESSAGES['zh-CN'].complianceFooterAccepted);
  });
});
