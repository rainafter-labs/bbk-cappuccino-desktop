import { createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticsSettingsSection } from '@/components/DiagnosticsSettingsSection';
import { FirmwareSettingsSection } from '@/components/FirmwareSettingsSection';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { SettingsModal } from '@/components/SettingsModal';
import { TopControlBar } from '@/components/TopControlBar';
import { PeripheralsSettingsSection } from '@/components/settings/PeripheralsSettingsSection';
import { SettingsSidebar } from '@/components/settings/SettingsSidebar';
import {
  SETTINGS_CATEGORIES,
  buildSettingsSearchIndex,
  filterSettingsSearchEntries,
} from '@/components/settings/settingsCatalog';
import { MESSAGES, resolveLocale } from '@/i18n';
import { setAppLogs } from '@/stores/logChannel';
import { DEFAULT_APP_PREFS } from '@/stores/prefsCodec';
import type * as AppStoreModule from '@/stores/useAppStore';
import { type AppStoreState, useAppStore } from '@/stores/useAppStore';
import type * as EmulatorStoreModule from '@/stores/useEmulatorStore';
import type { EmulatorStoreState } from '@/stores/useEmulatorStore';
import { DEFAULT_SETTINGS_TAB } from '@/types';

// Why: Node SSR 测试直接读取真实 Zustand store 当前切片，覆盖动态电量、外设与二级页状态。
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

vi.mock('@/stores/useEmulatorStore', async (importOriginal) => {
  const actual = await importOriginal<typeof EmulatorStoreModule>();
  const bound = ((selector?: (s: EmulatorStoreState) => unknown) => {
    const state = actual.useEmulatorStore.getState();
    return selector ? selector(state) : state;
  }) as typeof actual.useEmulatorStore;
  Object.assign(bound, actual.useEmulatorStore);
  return {
    ...actual,
    useEmulatorStore: bound,
  };
});

describe('iOS Settings split layout, Liquid Glass sidebar, subpages, and peripherals view', () => {
  beforeEach(() => {
    useAppStore.setState({
      ...DEFAULT_APP_PREFS,
      locale: 'zh-CN',
      systemLocale: 'zh-CN',
      settingsOpen: true,
      settingsTab: 'general',
    });
    setAppLogs(['[emu] boot ok', '[emu] audio ready']);
  });

  it('indexes and filters bilingual settings entries across Chinese and English terms', () => {
    const zhIndex = buildSettingsSearchIndex('zh-CN');
    expect(zhIndex.length).toBeGreaterThanOrEqual(15);

    const msaaMatches = filterSettingsSearchEntries(zhIndex, 'msaa');
    expect(msaaMatches.some((item) => item.tab === 'display' && item.anchor === 'display-render')).toBe(true);

    const batteryMatches = filterSettingsSearchEntries(zhIndex, '电池 电量');
    expect(batteryMatches.some((item) => item.tab === 'peripherals' && item.anchor === 'peripherals-battery')).toBe(
      true,
    );

    const cameraMatches = filterSettingsSearchEntries(zhIndex, '摄像头');
    expect(cameraMatches.some((item) => item.tab === 'peripherals' && item.title === '摄像头')).toBe(true);

    const firmwareMatches = filterSettingsSearchEntries(zhIndex, 'rom');
    expect(firmwareMatches.some((item) => item.tab === 'firmware' && item.anchor === 'firmware-directory')).toBe(true);

    expect(filterSettingsSearchEntries(zhIndex, '   ')).toHaveLength(0);
    expect(filterSettingsSearchEntries(zhIndex, 'definitely-nonexistent-setting-xyz')).toHaveLength(0);
  });

  it('renders 6 spacing-separated sidebar tabs with SVG icon badges, no right-side summary, and updated Keymap title', () => {
    const t = MESSAGES['zh-CN'];

    const navHtml = renderToStaticMarkup(
      createElement(SettingsSidebar, {
        t,
        activeTab: 'display',
        searchQuery: '',
        searchResults: [],
        activeSearchId: null,
        onSelectTab: () => {},
        onSearchQueryChange: () => {},
        onSelectSearchEntry: () => {},
      }),
    );

    // 侧栏搜索使用 40px 高度的 Liquid Glass GlassInput，分组间使用间距标记而非分割线元素
    expect(navHtml).toContain('role="searchbox"');
    expect(navHtml).toContain('data-glass-host');
    expect(navHtml).toContain('height:40px');
    expect(navHtml).not.toContain('role="separator"');
    expect(navHtml).toContain('data-group-start="true"');
    expect(navHtml).toContain('role="tablist"');
    expect(navHtml).toContain('aria-orientation="vertical"');
    for (const cat of SETTINGS_CATEGORIES) {
      expect(navHtml).toContain(`data-settings-tab="${cat.id}"`);
    }
    expect(navHtml).toContain('按键方案');
    expect(navHtml).not.toContain('键位与手柄');
    expect(navHtml).not.toContain('settings-nav-summary');
    expect(navHtml).toContain('<rect width="26" height="26" rx="8"');

    const results = filterSettingsSearchEntries(buildSettingsSearchIndex('zh-CN'), 'gpu');
    const searchHtml = renderToStaticMarkup(
      createElement(SettingsSidebar, {
        t,
        activeTab: 'display',
        searchQuery: 'gpu',
        searchResults: results,
        activeSearchId: results[0]?.id ?? null,
        onSelectTab: () => {},
        onSearchQueryChange: () => {},
        onSelectSearchEntry: () => {},
      }),
    );

    expect(searchHtml).toContain('role="listbox"');
    expect(searchHtml).toContain(t.gpuAdapterLabel);
    expect(searchHtml).not.toContain('role="tablist"');
  });

  it('renders PeripheralsSettingsSection with Liquid Glass RangeSlider and updated Camera row', () => {
    useAppStore.getState().openSettings('peripherals');
    expect(useAppStore.getState().settingsOpen).toBe(true);
    expect(useAppStore.getState().settingsTab).toBe('peripherals');

    useAppStore.setState({
      powerEnv: { batteryPct: 79, charger: true, headset: true },
    });

    const html = renderToStaticMarkup(
      createElement(PeripheralsSettingsSection, {
        highlightAnchor: 'peripherals-battery',
        onSetPowerEnv: () => {},
      }),
    );

    expect(html).toContain('79%');
    expect(html).toContain(MESSAGES['zh-CN'].peripheralsChargingBadge);
    expect(html).toContain('ios-battery-slider-wrap');
    expect(html).toContain('<canvas');
    expect(html).not.toContain('ios-green-slider');
    expect(html).not.toContain('settings-battery-meter-track');
    expect(html).toContain('摄像头');
    expect(html).not.toContain('前置摄像头');
    expect(html).toContain('当前手机模拟器的摄像头状态');
    expect(html).toContain('data-settings-highlight="true"');
  });

  it('renders iOS secondary pages for option checklists, about licenses, and full-height logs', () => {
    const t = MESSAGES['zh-CN'];

    const qualitySubpageHtml = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'display',
        subpage: 'quality',
        onNavigateSubpage: () => {},
      }),
    );
    expect(qualitySubpageHtml).toContain('role="radiogroup"');
    expect(qualitySubpageHtml).toContain('aria-checked="true"');
    expect(qualitySubpageHtml).toContain(t.qualityHigh);

    const generalRootHtml = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'general',
        subpage: null,
        onNavigateSubpage: () => {},
      }),
    );
    expect(generalRootHtml).toContain('主题');
    expect(generalRootHtml).toContain('跟随系统');
    expect(generalRootHtml).toContain('关于本应用');
    expect(generalRootHtml).toContain('开源与许可证');
    expect(generalRootHtml).toContain('应用版本');
    expect(generalRootHtml).toContain(`v${APP_BUILD_VERSION}`);

    const themeSubpageHtml = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'general',
        subpage: 'theme',
        onNavigateSubpage: () => {},
      }),
    );
    expect(themeSubpageHtml).toContain('浅色模式');
    expect(themeSubpageHtml).toContain('深色模式');
    expect(themeSubpageHtml).toContain('跟随系统');

    const aboutSubpageHtml = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'general',
        subpage: 'about',
        onNavigateSubpage: () => {},
      }),
    );
    expect(aboutSubpageHtml).toContain('GPL-3.0-or-later');
    expect(aboutSubpageHtml).toContain('GPL-2.0-only');
    expect(aboutSubpageHtml).toContain('https://github.com/rainafter-labs/bbk-cappuccino-desktop');
    expect(aboutSubpageHtml).toContain('https://github.com/rainafter-labs/bbk-cappuccino-emulator');
    expect(aboutSubpageHtml).toContain('https://github.com/rainafter-labs/bbk-cappuccino-blender');
    expect(aboutSubpageHtml.match(/ios-row-chevron/g)?.length).toBe(3);

    const logsRootHtml = renderToStaticMarkup(
      createElement(DiagnosticsSettingsSection, {
        isTauriEnv: false,
        benchmarkSpin: false,
        subpage: null,
        onNavigateSubpage: () => {},
        onRunBench: () => {},
        onConnectSidecar: async () => {},
        onPing: async () => {},
        onRestartSidecar: async () => {},
        onStopSidecar: async () => {},
        onBootCurrentFirmware: async () => {},
        onPickFirmwareAndBoot: async () => {},
        onRunControl: () => {},
      }),
    );
    expect(logsRootHtml).toContain('2 条');
    expect(logsRootHtml).not.toContain('ios-logs-subpage');

    const logsSubpageHtml = renderToStaticMarkup(
      createElement(DiagnosticsSettingsSection, {
        isTauriEnv: false,
        benchmarkSpin: false,
        subpage: 'logs',
        onNavigateSubpage: () => {},
        onRunBench: () => {},
        onConnectSidecar: async () => {},
        onPing: async () => {},
        onRestartSidecar: async () => {},
        onStopSidecar: async () => {},
        onBootCurrentFirmware: async () => {},
        onPickFirmwareAndBoot: async () => {},
        onRunControl: () => {},
      }),
    );
    expect(logsSubpageHtml).toContain('ios-logs-subpage');
    expect(logsSubpageHtml).toContain('[emu] boot ok');
  });

  it('renders SettingsModal close control as a 40px tinted Liquid Glass button instead of plain button', () => {
    const t = MESSAGES['zh-CN'];
    const html = renderToStaticMarkup(
      createElement(SettingsModal, {
        isTauriEnv: false,
        benchmarkSpin: false,
        onSetPowerEnv: () => {},
        onBootFirmware: async () => {},
        onToggleSd: () => {},
        onPickSdDir: () => {},
        onClearSdDir: () => {},
        onRunBench: () => {},
        onConnectSidecar: async () => {},
        onPing: async () => {},
        onRestartSidecar: async () => {},
        onStopSidecar: async () => {},
        onBootCurrentFirmware: async () => {},
        onPickFirmwareAndBoot: async () => {},
        onRunControl: () => {},
      }),
    );

    expect(html).toContain(`aria-label="${t.settingsCloseLabel}"`);
    expect(html).toContain('settings-header-glass-btn');
    expect(html).toContain('h-10! w-10!');
    expect(html).not.toContain('settings-close-btn');
  });

  it('omits redundant SD card subtitle on the Firmware settings root row', () => {
    useAppStore.setState({
      bootOptions: {
        ...DEFAULT_APP_PREFS.bootOptions,
        sdDir: '/tmp/custom/sd',
      },
    });

    const html = renderToStaticMarkup(
      createElement(FirmwareSettingsSection, {
        isTauriEnv: false,
        onBootFirmware: async () => {},
        onToggleSd: () => {},
        onPickSdDir: () => {},
        onClearSdDir: () => {},
      }),
    );

    expect(html).toContain('SD 卡目录');
    expect(html).not.toContain('<span class="ios-row-desc">sd</span>');
  });

  it('defaults locale to system and resolves Chinese environments to zh-CN and others to en-US', () => {
    expect(DEFAULT_APP_PREFS.locale).toBe('system');
    expect(resolveLocale('system', 'zh-CN', ['en-US'])).toBe('zh-CN');
    expect(resolveLocale('system', 'zh-TW', ['en-US'])).toBe('zh-CN');
    expect(resolveLocale('system', 'en-US', ['zh-CN'])).toBe('en-US');
    expect(resolveLocale('system', 'ja-JP', ['zh-CN'])).toBe('en-US');
    expect(resolveLocale('system', null, ['zh-Hans-CN'])).toBe('zh-CN');
    expect(resolveLocale('system', null, ['fr-FR'])).toBe('en-US');
    expect(resolveLocale('zh-CN', 'en-US', ['en-US'])).toBe('zh-CN');
    expect(resolveLocale('en-US', 'zh-CN', ['zh-CN'])).toBe('en-US');

    useAppStore.setState({ ...DEFAULT_APP_PREFS, locale: 'system', systemLocale: 'zh-CN' });
    const langSubpageZh = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'general',
        subpage: 'language',
        onNavigateSubpage: () => {},
      }),
    );
    expect(langSubpageZh).toContain('跟随系统');
    expect(langSubpageZh).toContain('简体中文');
    expect(langSubpageZh).toContain('English');

    useAppStore.setState({ ...DEFAULT_APP_PREFS, locale: 'system', systemLocale: 'en-US' });
    const langSubpageEn = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'general',
        subpage: 'language',
        onNavigateSubpage: () => {},
      }),
    );
    expect(langSubpageEn).toContain('System');
  });

  it('opens Battery & Peripherals (the first settings category) by default from the menu button', () => {
    expect(DEFAULT_SETTINGS_TAB).toBe('peripherals');
    expect(SETTINGS_CATEGORIES[0]?.id).toBe(DEFAULT_SETTINGS_TAB);

    useAppStore.setState({ settingsOpen: false, settingsTab: 'general' });

    const findElementById = (node: ReactNode, id: string): { onClick?: () => void } | null => {
      if (Array.isArray(node)) {
        for (const item of node) {
          const found = findElementById(item, id);
          if (found) return found;
        }
        return null;
      }
      if (!isValidElement<{ id?: string; onClick?: () => void; children?: ReactNode }>(node)) {
        return null;
      }
      if (node.props.id === id) {
        return node.props;
      }
      return findElementById(node.props.children, id);
    };

    const tree = TopControlBar({
      onPowerOrBoot: () => {},
      onRunControl: () => {},
      onSetSpeed: () => {},
      onScreenshot: () => {},
    });
    const settingsBtn = findElementById(tree, 'settings-control');
    expect(settingsBtn?.onClick).toBeTypeOf('function');

    settingsBtn?.onClick?.();
    expect(useAppStore.getState().settingsOpen).toBe(true);
    expect(useAppStore.getState().settingsTab).toBe('peripherals');
  });
});
