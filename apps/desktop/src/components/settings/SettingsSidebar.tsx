import type { KeyboardEvent } from 'react';
import { GlassInput, type GlassInputProps, GlassLens } from '@bbk-cappuccino/ui';

// Why: GlassInput 默认使用偏重的浮层阴影（shadow 1.74 / softness 4.17 / offset 1.82），
// 在紧凑侧栏中会向下溢出压住首条导航项；通过 optics 收窄阴影强度、扩散与下偏移以贴合侧栏比例。
const SEARCH_INPUT_OPTICS: NonNullable<GlassInputProps['optics']> = {
  shadow: 0.45,
  shadowSoftness: 1.35,
  shadowOffset: 0.55,
};
import { Search } from '@/components/icons/settingsIcons';
import { SettingsIconBadge } from '@/components/settings/SettingsIconBadge';
import {
  SETTINGS_CATEGORIES,
  getSettingsCategorySummary,
  type SettingsSearchEntry,
  type SettingsSummaryContext,
} from '@/components/settings/settingsCatalog';
import type { AppMessages } from '@/i18n';
import type { SettingsTab } from '@/types';

export interface SettingsSidebarProps {
  t: AppMessages;
  activeTab: SettingsTab;
  searchQuery: string;
  searchResults: readonly SettingsSearchEntry[];
  activeSearchId: string | null;
  summaryContext: SettingsSummaryContext;
  onSelectTab: (tab: SettingsTab) => void;
  onSearchQueryChange: (query: string) => void;
  onSelectSearchEntry: (entry: SettingsSearchEntry) => void;
}

/**
 * Apple 设置左侧液态玻璃导航栏：Liquid Glass 胶囊搜索框 + 实时检索结果 + 三组留白分组导航（垂直 GlassLens 滑动折射）。
 */
export function SettingsSidebar({
  t,
  activeTab,
  searchQuery,
  searchResults,
  activeSearchId,
  summaryContext,
  onSelectTab,
  onSearchQueryChange,
  onSelectSearchEntry,
}: SettingsSidebarProps) {
  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;

  const handleNavKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = SETTINGS_CATEGORIES.findIndex((item) => item.id === activeTab);
    if (idx === -1) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIdx = (idx + 1) % SETTINGS_CATEGORIES.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + SETTINGS_CATEGORIES.length) % SETTINGS_CATEGORIES.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = SETTINGS_CATEGORIES.length - 1;
    }
    if (nextIdx === null) return;
    event.preventDefault();
    const target = SETTINGS_CATEGORIES[nextIdx];
    if (target) {
      onSelectTab(target.id);
      const nextBtn = event.currentTarget.querySelector<HTMLButtonElement>(`[data-settings-tab="${target.id}"]`);
      nextBtn?.focus();
    }
  };

  return (
    <aside className="settings-sidebar" aria-label={t.settingsTitle}>
      <div className="settings-sidebar-top">
        <div className="settings-sidebar-brand">
          <span className="settings-sidebar-title">{t.settingsTitle}</span>
        </div>

        {/* Why: 左侧栏搜索采用官方 GlassInput（40px 高度对齐侧栏条目，内置液态玻璃胶囊与可分离清除液滴）；使用 text+searchbox 避免 WebKit 原生清除按钮重复。 */}
        <GlassInput
          size="md"
          type="text"
          role="searchbox"
          inputMode="search"
          enterKeyHint="search"
          value={searchQuery}
          onValueChange={(next) => onSearchQueryChange(next)}
          placeholder={t.settingsSearchPlaceholder}
          aria-label={t.settingsSearchPlaceholder}
          clearLabel={t.settingsSearchClear}
          optics={SEARCH_INPUT_OPTICS}
          start={<Search size={16} strokeWidth={2} aria-hidden="true" />}
          className="w-full"
          onKeyDown={(e) => {
            // Why: 输入搜索词时按 Esc 先清空检索条件，避免直接触发外层 GlassDialog 关闭。
            if (e.key === 'Escape' && searchQuery.length > 0) {
              e.preventDefault();
              e.stopPropagation();
              onSearchQueryChange('');
            }
          }}
        />
      </div>

      <div className="lg-scroll-area -mx-1 px-1">
        {isSearching ? (
          searchResults.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12.5px] opacity-55">{t.settingsSearchEmpty}</div>
          ) : (
            <div role="listbox" aria-label={t.settingsSearchPlaceholder} className="flex flex-col gap-1 py-0.5">
              {searchResults.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={activeSearchId === entry.id}
                  data-active={activeSearchId === entry.id ? 'true' : undefined}
                  className="settings-search-result"
                  onClick={() => onSelectSearchEntry(entry)}
                >
                  <SettingsIconBadge tab={entry.tab} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium leading-tight">{entry.title}</span>
                    <span className="block truncate text-[11.5px] opacity-55">{entry.categoryTitle}</span>
                  </span>
                </button>
              ))}
            </div>
          )
        ) : (
          <div
            role="tablist"
            aria-label={t.settingsBtn}
            aria-orientation="vertical"
            data-glass-host=""
            className="settings-sidebar-nav relative isolate"
            onKeyDown={handleNavKeyDown}
          >
            <GlassLens value={activeTab} orientation="vertical" />
            {SETTINGS_CATEGORIES.map((category, index) => {
              const prevGroup = index > 0 ? SETTINGS_CATEGORIES[index - 1]?.group : category.group;
              const isGroupStart = index > 0 && prevGroup !== category.group;
              const selected = category.id === activeTab;
              const summary = getSettingsCategorySummary(category.id, t, summaryContext);

              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  data-settings-tab={category.id}
                  data-group-start={isGroupStart ? 'true' : undefined}
                  className="settings-nav-item"
                  onClick={() => onSelectTab(category.id)}
                >
                  {selected && (
                    <span
                      aria-hidden="true"
                      data-glass-highlight=""
                      className="settings-nav-pill [[data-glass-moving]_&]:opacity-0"
                    />
                  )}
                  <SettingsIconBadge tab={category.id} />
                  <span className="relative z-20 min-w-0 truncate">{category.getTitle(t)}</span>
                  {summary && <span className="settings-nav-summary">{summary}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
