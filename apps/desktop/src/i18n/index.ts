import { EN_US_MESSAGES } from '@/i18n/en-US';
import { type AppMessages, ZH_CN_MESSAGES } from '@/i18n/zh-CN';

/** 持久化语言偏好（默认跟随系统） */
export type LocalePreference = 'system' | 'zh-CN' | 'en-US';

/** 实际渲染语言 */
export type Locale = 'zh-CN' | 'en-US';

export const MESSAGES: Record<Locale, AppMessages> = {
  'zh-CN': ZH_CN_MESSAGES,
  'en-US': EN_US_MESSAGES,
};

/** 判断语言标签是否属于中文语系（匹配 zh / zh-CN / zh_TW / zh-Hans 等） */
export function isChineseLocaleTag(tag: string | null | undefined): boolean {
  if (!tag) return false;
  const normalized = tag.trim().toLowerCase().replaceAll('_', '-');
  return normalized === 'zh' || normalized.startsWith('zh-');
}

function readBrowserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages;
  }
  return navigator.language ? [navigator.language] : [];
}

/**
 * 将语言偏好解析为最终展示语言：
 * - 显式指定 `zh-CN` / `en-US` 时直接使用；
 * - 设为 `system` 时优先依据宿主系统区域标签（Linux/桌面端环境变量），回退浏览器 `navigator.languages`，
 *   中文环境展示中文，其余语系统一展示英文。
 */
export function resolveLocale(
  pref: LocalePreference,
  systemHint?: string | null,
  browserLanguages: readonly string[] = readBrowserLanguages(),
): Locale {
  if (pref === 'zh-CN' || pref === 'en-US') {
    return pref;
  }
  const cleanHint = systemHint?.trim();
  if (cleanHint) {
    return isChineseLocaleTag(cleanHint) ? 'zh-CN' : 'en-US';
  }
  const primary = browserLanguages.find((lang) => Boolean(lang?.trim()));
  if (primary) {
    return isChineseLocaleTag(primary) ? 'zh-CN' : 'en-US';
  }
  return 'en-US';
}

export type { AppMessages };
