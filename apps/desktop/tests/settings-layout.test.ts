import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticsSettingsSection } from '@/components/DiagnosticsSettingsSection';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { SettingsModal } from '@/components/SettingsModal';
import { PeripheralsSettingsSection } from '@/components/settings/PeripheralsSettingsSection';
import { SettingsSidebar } from '@/components/settings/SettingsSidebar';
import {
  SETTINGS_CATEGORIES,
  buildSettingsSearchIndex,
  filterSettingsSearchEntries,
  getSettingsCategorySummary,
} from '@/components/settings/settingsCatalog';
import { MESSAGES } from '@/i18n';
import { DEFAULT_APP_PREFS } from '@/stores/prefsCodec';
import type * as AppStoreModule from '@/stores/useAppStore';
import { type AppStoreState, useAppStore } from '@/stores/useAppStore';
import type * as EmulatorStoreModule from '@/stores/useEmulatorStore';
import { type EmulatorStoreState, useEmulatorStore } from '@/stores/useEmulatorStore';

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
      settingsOpen: true,
      settingsTab: 'general',
    });
    useEmulatorStore.setState({
      logs: ['[emu] boot ok', '[emu] audio ready'],
    });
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

  it('renders 6 spacing-separated sidebar tabs with GlassInput search and switches to search results when querying', () => {
    const t = MESSAGES['zh-CN'];
    const summaryContext = {
      locale: 'zh-CN' as const,
      quality: 'ultra' as const,
      batteryPct: 85,
      charger: true,
      hasFirmwareDir: true,
      hasCustomKeymap: true,
      transportMode: 'mock' as const,
      sidecarBooted: false,
    };

    expect(getSettingsCategorySummary('peripherals', t, summaryContext)).toBe('⚡ 85%');
    expect(getSettingsCategorySummary('firmware', t, summaryContext)).toBe(t.firmwareReadyShort);
    expect(getSettingsCategorySummary('display', t, summaryContext)).toBe(t.qualityUltra);

    const navHtml = renderToStaticMarkup(
      createElement(SettingsSidebar, {
        t,
        activeTab: 'display',
        searchQuery: '',
        searchResults: [],
        activeSearchId: null,
        summaryContext,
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
    expect(navHtml).toContain('⚡ 85%');
    expect(navHtml).toContain(t.firmwareReadyShort);

    const results = filterSettingsSearchEntries(buildSettingsSearchIndex('zh-CN'), 'gpu');
    const searchHtml = renderToStaticMarkup(
      createElement(SettingsSidebar, {
        t,
        activeTab: 'display',
        searchQuery: 'gpu',
        searchResults: results,
        activeSearchId: results[0]?.id ?? null,
        summaryContext,
        onSelectTab: () => {},
        onSearchQueryChange: () => {},
        onSelectSearchEntry: () => {},
      }),
    );

    expect(searchHtml).toContain('role="listbox"');
    expect(searchHtml).toContain(t.gpuAdapterLabel);
    expect(searchHtml).not.toContain('role="tablist"');
  });

  it('renders PeripheralsSettingsSection with a single green range slider and updated Camera row', () => {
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
    expect(html).toContain('type="range"');
    expect(html).toContain('class="ios-green-slider"');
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

    const aboutSubpageHtml = renderToStaticMarkup(
      createElement(SettingsBodySections, {
        section: 'general',
        subpage: 'about',
        onNavigateSubpage: () => {},
      }),
    );
    expect(aboutSubpageHtml).toContain('GPL-3.0-or-later');
    expect(aboutSubpageHtml).toContain('GPL-2.0-only');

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
});
