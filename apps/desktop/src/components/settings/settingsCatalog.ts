import type { QualityTier } from '@bbk-cappuccino/scene';
import { MESSAGES, type AppMessages, type Locale } from '@/i18n';
import type { SettingsTab, TransportMode } from '@/types';

export interface SettingsCategoryDef {
  id: SettingsTab;
  group: 'device' | 'experience' | 'developer';
  getTitle: (t: AppMessages) => string;
}

export interface SettingsSearchEntry {
  id: string;
  tab: SettingsTab;
  anchor: string;
  title: string;
  subtitle: string;
  categoryTitle: string;
  searchText: string;
}

export interface SettingsSummaryContext {
  locale: Locale;
  quality: QualityTier;
  batteryPct: number;
  charger: boolean;
  hasFirmwareDir: boolean;
  hasCustomKeymap: boolean;
  transportMode: TransportMode;
  sidecarBooted: boolean;
}

/** 左侧导航 3 组 6 项结构定义（顺序与分组分隔线以此为准） */
export const SETTINGS_CATEGORIES: readonly SettingsCategoryDef[] = [
  { id: 'peripherals', group: 'device', getTitle: (t) => t.peripheralsBtn },
  { id: 'firmware', group: 'device', getTitle: (t) => t.firmwareTabTitle },
  { id: 'general', group: 'experience', getTitle: (t) => t.generalSettings },
  { id: 'display', group: 'experience', getTitle: (t) => t.displayTabTitle },
  { id: 'input', group: 'experience', getTitle: (t) => t.keymapTabTitle },
  { id: 'diagnostics', group: 'developer', getTitle: (t) => t.diagnosticsTabTitle },
];

export function getSettingsCategoryTitle(tab: SettingsTab, t: AppMessages): string {
  return SETTINGS_CATEGORIES.find((item) => item.id === tab)?.getTitle(t) ?? t.settingsTitle;
}

/** 计算侧栏每项右侧的紧凑实时摘要（对齐 Apple 设置副标风格） */
export function getSettingsCategorySummary(
  tab: SettingsTab,
  t: AppMessages,
  ctx: SettingsSummaryContext,
): string | null {
  switch (tab) {
    case 'peripherals':
      return ctx.charger ? `⚡ ${ctx.batteryPct}%` : `${ctx.batteryPct}%`;
    case 'firmware':
      return ctx.hasFirmwareDir ? t.firmwareReadyShort : t.firmwareUnsetShort;
    case 'general':
      return ctx.locale === 'zh-CN' ? '中文' : 'EN';
    case 'display':
      return ctx.quality === 'ultra' ? t.qualityUltra : ctx.quality === 'high' ? t.qualityHigh : t.qualityLow;
    case 'input':
      return ctx.hasCustomKeymap ? t.keymapCustomShort : null;
    case 'diagnostics':
      return ctx.sidecarBooted ? t.sidecarMode : ctx.transportMode === 'tauri' ? t.sidecarMode : t.mockMode;
  }
}

interface SearchSeed {
  id: string;
  tab: SettingsTab;
  anchor: string;
  titleKey: keyof AppMessages;
  subtitleKey?: keyof AppMessages;
  extraKeywords: string;
}

const SEARCH_SEEDS: readonly SearchSeed[] = [
  {
    id: 'battery',
    tab: 'peripherals',
    anchor: 'peripherals-battery',
    titleKey: 'batteryLevelLabel',
    subtitleKey: 'peripheralsBatteryTitle',
    extraKeywords: 'battery power 电量 电池 百分比',
  },
  {
    id: 'charger',
    tab: 'peripherals',
    anchor: 'peripherals-devices',
    titleKey: 'chargerLabel',
    subtitleKey: 'chargerOnDesc',
    extraKeywords: 'usb charge charging 充电 电源',
  },
  {
    id: 'headset',
    tab: 'peripherals',
    anchor: 'peripherals-devices',
    titleKey: 'headsetLabel',
    subtitleKey: 'headsetOnDesc',
    extraKeywords: 'audio headphone earphone 耳机 扬声器',
  },
  {
    id: 'camera',
    tab: 'peripherals',
    anchor: 'peripherals-devices',
    titleKey: 'peripheralsCameraLabel',
    subtitleKey: 'peripheralsCameraDesc',
    extraKeywords: 'webcam video 摄像头 相机 状态',
  },
  {
    id: 'firmware-dir',
    tab: 'firmware',
    anchor: 'firmware-directory',
    titleKey: 'firmwareDirLabel',
    subtitleKey: 'firmwareDirTitle',
    extraKeywords: 'rom folder bin 固件 目录 校验',
  },
  {
    id: 'boot-options',
    tab: 'firmware',
    anchor: 'firmware-boot',
    titleKey: 'bootOptionsTitle',
    subtitleKey: 'optVirtualSim',
    extraKeywords: 'sim network boot anim 跳过开机动画 虚拟sim 联网',
  },
  {
    id: 'sd-card',
    tab: 'firmware',
    anchor: 'firmware-boot',
    titleKey: 'optSdCard',
    subtitleKey: 'sdCardTitle',
    extraKeywords: 'storage sdcard mount 挂载 存储卡',
  },
  {
    id: 'language',
    tab: 'general',
    anchor: 'general-preferences',
    titleKey: 'language',
    subtitleKey: 'generalSettings',
    extraKeywords: 'locale i18n 中文 english 语言',
  },
  {
    id: 'hud-hint',
    tab: 'general',
    anchor: 'general-preferences',
    titleKey: 'showHudHintLabel',
    subtitleKey: 'showHudHintDesc',
    extraKeywords: 'hud overlay shortcut 操作提示 快捷键',
  },
  {
    id: 'about',
    tab: 'general',
    anchor: 'general-about',
    titleKey: 'aboutTitle',
    subtitleKey: 'aboutBody',
    extraKeywords: 'license gpl open source 关于 许可 开源',
  },
  {
    id: 'scene-quality',
    tab: 'display',
    anchor: 'display-scene',
    titleKey: 'quality',
    subtitleKey: 'sceneSettings',
    extraKeywords: 'lighting backdrop studio warm 画质 灯光 台面 投影 场景',
  },
  {
    id: 'gpu-adapter',
    tab: 'display',
    anchor: 'display-gpu',
    titleKey: 'gpuAdapterLabel',
    subtitleKey: 'gpuSectionSubtitle',
    extraKeywords: 'gpu graphics igpu dgpu 显卡 独显 集显',
  },
  {
    id: 'render-details',
    tab: 'display',
    anchor: 'display-render',
    titleKey: 'renderOptionsTitle',
    subtitleKey: 'renderSupersample',
    extraKeywords: 'hdr msaa gtao smaa agx bloom supersample 抗锯齿 超采样 阴影 辉光',
  },
  {
    id: 'keymap',
    tab: 'input',
    anchor: 'input-keymap',
    titleKey: 'keymapTitle',
    subtitleKey: 'keymapPresetLabel',
    extraKeywords: 'keyboard gamepad controller wasd numpad 键位 键盘 手柄 映射',
  },
  {
    id: 'benchmark',
    tab: 'diagnostics',
    anchor: 'diagnostics-bench',
    titleKey: 'benchLabel',
    subtitleKey: 'runBench',
    extraKeywords: 'fps performance 性能 基准 帧率',
  },
  {
    id: 'runtime-metrics',
    tab: 'diagnostics',
    anchor: 'diagnostics-metrics',
    titleKey: 'runtimeInfo',
    subtitleKey: 'fpsAvg',
    extraKeywords: 'webgl draw calls triangles latency 运行信息 指标 延迟',
  },
  {
    id: 'transport',
    tab: 'diagnostics',
    anchor: 'diagnostics-transport',
    titleKey: 'transport',
    subtitleKey: 'sidecarMode',
    extraKeywords: 'sidecar mock kernel ping pause reset 内核 连接 预览',
  },
  {
    id: 'smoke-tests',
    tab: 'diagnostics',
    anchor: 'diagnostics-smoke',
    titleKey: 'smokeTests',
    subtitleKey: 'webaudioSmoke',
    extraKeywords: 'webaudio hrtf camera test 硬件检测 音频 摄像头',
  },
  {
    id: 'logs',
    tab: 'diagnostics',
    anchor: 'diagnostics-logs',
    titleKey: 'logsTitle',
    subtitleKey: 'diagnosticsTabTitle',
    extraKeywords: 'debug console 日志 调试',
  },
];

/**
 * 构建双语设置搜索索引（同时纳入中英文词条，支持中文界面输入英文术语如 MSAA/GPU/ROM 命中）。
 */
export function buildSettingsSearchIndex(locale: Locale): SettingsSearchEntry[] {
  const t = MESSAGES[locale];
  const zh = MESSAGES['zh-CN'];
  const en = MESSAGES['en-US'];

  return SEARCH_SEEDS.map((seed) => {
    const categoryTitle = getSettingsCategoryTitle(seed.tab, t);
    const title = t[seed.titleKey];
    const subtitle = seed.subtitleKey ? t[seed.subtitleKey] : categoryTitle;
    const bilingualParts = [
      title,
      subtitle,
      categoryTitle,
      zh[seed.titleKey],
      en[seed.titleKey],
      seed.subtitleKey ? zh[seed.subtitleKey] : '',
      seed.subtitleKey ? en[seed.subtitleKey] : '',
      seed.extraKeywords,
    ];
    return {
      id: seed.id,
      tab: seed.tab,
      anchor: seed.anchor,
      title,
      subtitle,
      categoryTitle,
      searchText: bilingualParts.join(' ').toLowerCase(),
    };
  });
}

export function filterSettingsSearchEntries(
  entries: readonly SettingsSearchEntry[],
  query: string,
): SettingsSearchEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  return entries.filter((entry) => tokens.every((token) => entry.searchText.includes(token)));
}
