import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  GlassButton,
  GlassDialog,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from '@bbk-cappuccino/ui';
import { DiagnosticsSettingsSection } from '@/components/DiagnosticsSettingsSection';
import { FirmwareSettingsSection } from '@/components/FirmwareSettingsSection';
import { SettingsBodySections } from '@/components/SettingsBodySections';
import { ChevronLeft, X } from '@/components/icons/settingsIcons';
import type { SettingsSubpageId } from '@/components/settings/IosSettingsPrimitives';
import { PeripheralsSettingsSection } from '@/components/settings/PeripheralsSettingsSection';
import { SettingsSidebar } from '@/components/settings/SettingsSidebar';
import {
  buildSettingsSearchIndex,
  filterSettingsSearchEntries,
  getSettingsCategoryTitle,
  type SettingsSearchEntry,
  type SettingsSummaryContext,
} from '@/components/settings/settingsCatalog';
import { MESSAGES, type AppMessages } from '@/i18n';
import { useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { BootPreferencesState, SettingsTab } from '@/types';

export interface SettingsModalProps {
  isTauriEnv: boolean;
  benchmarkSpin: boolean;
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
  onSetPowerEnv: (patch: { batteryPct?: number; charger?: boolean; headset?: boolean }) => void;
  onBootFirmware: (firmwareDir: string | undefined, opts: BootPreferencesState) => Promise<void>;
  onToggleSd: () => void;
  onPickSdDir: () => void;
  onClearSdDir: () => void;
  onRunBench: () => void;
  onConnectSidecar: () => Promise<void>;
  onPing: () => Promise<void>;
  onRestartSidecar: () => Promise<void>;
  onStopSidecar: () => Promise<void>;
  onBootCurrentFirmware: () => Promise<void>;
  onPickFirmwareAndBoot: () => Promise<void>;
  onRunControl: (op: 'pause' | 'resume' | 'reset') => void;
}

function getSettingsSubpageTitle(subpage: SettingsSubpageId, t: AppMessages): string {
  switch (subpage) {
    case 'language':
      return t.language;
    case 'about':
      return t.aboutTitle;
    case 'quality':
      return t.quality;
    case 'lighting':
      return t.lighting;
    case 'gpu':
      return t.gpuAdapterLabel;
    case 'supersample':
      return t.renderSupersample;
    case 'keymap-preset':
      return t.keymapPresetLabel;
    case 'firmware-detail':
      return t.firmwareDetailTitle;
    case 'sd-card':
      return t.sdCardTitle;
    case 'transport-mode':
      return t.transport;
    case 'kernel-controls':
      return t.kernelControlsTitle;
    case 'logs':
      return t.logsTitle;
  }
}

/** 桌面壳统一设置窗口：外层液态玻璃 + 左侧 Liquid Glass 搜索与分类导航 + 右侧纯 iOS 设置二级页 */
export function SettingsModal({
  isTauriEnv,
  benchmarkSpin,
  onRefreshGpuStatus,
  onRestartApp,
  onSetPowerEnv,
  onBootFirmware,
  onToggleSd,
  onPickSdDir,
  onClearSdDir,
  onRunBench,
  onConnectSidecar,
  onPing,
  onRestartSidecar,
  onStopSidecar,
  onBootCurrentFirmware,
  onPickFirmwareAndBoot,
  onRunControl,
}: SettingsModalProps) {
  const open = useAppStore((s) => s.settingsOpen);
  const section = useAppStore((s) => s.settingsTab);
  const locale = useAppStore((s) => s.locale);
  const quality = useAppStore((s) => s.quality);
  const powerEnv = useAppStore((s) => s.powerEnv);
  const firmwareDir = useAppStore((s) => s.firmwareDir);
  const keymapPreset = useAppStore((s) => s.keymapPreset);
  const customKeymap = useAppStore((s) => s.customKeymap);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);

  const transportMode = useEmulatorStore((s) => s.transportMode);
  const sidecarBooted = useEmulatorStore((s) => s.sidecarBooted);

  const [subpage, setSubpage] = useState<SettingsSubpageId | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchId, setActiveSearchId] = useState<string | null>(null);
  const [highlightAnchor, setHighlightAnchor] = useState<string | null>(null);

  const headingId = useId();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const t = MESSAGES[locale];
  const currentTitle = subpage ? getSettingsSubpageTitle(subpage, t) : getSettingsCategoryTitle(section, t);

  const searchIndex = useMemo(() => buildSettingsSearchIndex(locale), [locale]);
  const searchResults = useMemo(
    () => filterSettingsSearchEntries(searchIndex, searchQuery),
    [searchIndex, searchQuery],
  );

  const summaryContext: SettingsSummaryContext = {
    locale,
    quality,
    batteryPct: powerEnv.batteryPct,
    charger: powerEnv.charger,
    hasFirmwareDir: Boolean(firmwareDir),
    hasCustomKeymap: keymapPreset !== 'default' || Object.keys(customKeymap).length > 0,
    transportMode,
    sidecarBooted,
  };

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleBack = useCallback(() => {
    setSubpage(null);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  // Why: 处于二级页面时按 Esc 优先返回上一级，避免直接关闭整个设置弹窗。
  useEffect(() => {
    if (!open || subpage === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      handleBack();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, subpage, handleBack]);

  const handleNavigateSubpage = useCallback((next: SettingsSubpageId) => {
    setSubpage(next);
    setHighlightAnchor(null);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setSubpage(null);
      setSearchQuery('');
      setActiveSearchId(null);
      setHighlightAnchor(null);
    }
    setSettingsOpen(nextOpen);
  };

  const handleSelectTab = (nextTab: SettingsTab) => {
    setSettingsTab(nextTab);
    setSubpage(null);
    setActiveSearchId(null);
    setHighlightAnchor(null);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const handleSelectSearchEntry = (entry: SettingsSearchEntry) => {
    setSettingsTab(entry.tab);
    setSubpage(null);
    setActiveSearchId(entry.id);
    setHighlightAnchor(entry.anchor);

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }

    // Why: 跨分类跳转时目标分组在下一帧挂载，延后一帧滚动定位可稳定滚入视口并触发短暂高亮。
    window.requestAnimationFrame(() => {
      const target = scrollRef.current?.querySelector<HTMLElement>(`[data-settings-anchor="${entry.anchor}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightAnchor(null);
    }, 1600);
  };

  return (
    <GlassDialog open={open} dismissible onOpenChange={handleOpenChange}>
      <GlassDialogContent
        tint={0.46}
        blur={16}
        className="h-[min(42rem,calc(100dvh-3rem))]! max-h-[calc(100dvh-2rem)]! w-[min(56rem,calc(100%-2.5rem))]! flex-row! gap-0! rounded-[28px]! p-0!"
        initialFocus={() => document.getElementById(headingId)}
        finalFocus={() => document.getElementById('settings-control')}
      >
        {/* Why: GlassDialogContent 保持 overflow-visible 以绘制 WebGL2 折射边；内层 .settings-shell 负责圆角裁切与左右分栏。 */}
        <div className="settings-shell">
          <SettingsSidebar
            t={t}
            activeTab={section}
            searchQuery={searchQuery}
            searchResults={searchResults}
            activeSearchId={activeSearchId}
            summaryContext={summaryContext}
            onSelectTab={handleSelectTab}
            onSearchQueryChange={(next) => {
              setSearchQuery(next);
              if (!next.trim()) setActiveSearchId(null);
            }}
            onSelectSearchEntry={handleSelectSearchEntry}
          />

          <div className="settings-main">
            <header className="settings-main-header">
              <div className="settings-header-slot settings-header-left">
                {subpage !== null && (
                  /* Why: GlassDialogContent 带有 data-glass-skip，弹窗内 clear 玻璃按钮会跳过弹窗背景直接采样底层 3D 画布；
                     采用官方 GlassButton material="tinted" 配合面板底色，保留液态玻璃质感同时杜绝背景穿透。 */
                  <GlassButton
                    material="tinted"
                    size="md"
                    tempo="quick"
                    pull={false}
                    aria-label={t.settingsBackLabel}
                    title={t.settingsBackLabel}
                    className="settings-header-glass-btn h-10! w-10! px-0! [&_svg]:size-5!"
                    onClick={handleBack}
                  >
                    <ChevronLeft size={20} strokeWidth={2.2} aria-hidden="true" />
                  </GlassButton>
                )}
              </div>

              <GlassDialogTitle id={headingId} tabIndex={-1} className="settings-main-title">
                {currentTitle}
              </GlassDialogTitle>
              <GlassDialogDescription className="sr-only">{t.settingsSubtitle}</GlassDialogDescription>

              <div className="settings-header-slot settings-header-right">
                <GlassButton
                  material="tinted"
                  size="md"
                  tempo="quick"
                  pull={false}
                  aria-label={t.settingsCloseLabel}
                  title={t.settingsCloseLabel}
                  className="settings-header-glass-btn h-10! w-10! px-0! [&_svg]:size-[18px]!"
                  onClick={() => handleOpenChange(false)}
                >
                  <X size={18} strokeWidth={2.2} aria-hidden="true" />
                </GlassButton>
              </div>
            </header>

            <div
              ref={scrollRef}
              key={`${section}:${subpage ?? 'root'}`}
              className={`lg-scroll-area settings-main-body ${subpage ? 'settings-subpage-enter' : ''}`}
            >
              {section === 'peripherals' ? (
                <PeripheralsSettingsSection highlightAnchor={highlightAnchor} onSetPowerEnv={onSetPowerEnv} />
              ) : section === 'firmware' ? (
                <FirmwareSettingsSection
                  isTauriEnv={isTauriEnv}
                  subpage={subpage}
                  highlightAnchor={highlightAnchor}
                  onNavigateSubpage={handleNavigateSubpage}
                  onBack={handleBack}
                  onBootFirmware={onBootFirmware}
                  onToggleSd={onToggleSd}
                  onPickSdDir={onPickSdDir}
                  onClearSdDir={onClearSdDir}
                />
              ) : section === 'diagnostics' ? (
                <DiagnosticsSettingsSection
                  isTauriEnv={isTauriEnv}
                  benchmarkSpin={benchmarkSpin}
                  subpage={subpage}
                  highlightAnchor={highlightAnchor}
                  onNavigateSubpage={handleNavigateSubpage}
                  onRunBench={onRunBench}
                  onConnectSidecar={onConnectSidecar}
                  onPing={onPing}
                  onRestartSidecar={onRestartSidecar}
                  onStopSidecar={onStopSidecar}
                  onBootCurrentFirmware={onBootCurrentFirmware}
                  onPickFirmwareAndBoot={onPickFirmwareAndBoot}
                  onRunControl={onRunControl}
                />
              ) : (
                <SettingsBodySections
                  section={section}
                  subpage={subpage}
                  highlightAnchor={highlightAnchor}
                  onNavigateSubpage={handleNavigateSubpage}
                  onRefreshGpuStatus={onRefreshGpuStatus}
                  onRestartApp={onRestartApp}
                />
              )}
            </div>
          </div>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}
