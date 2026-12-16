import {
  areRenderOptionsEqual,
  getDefaultRenderOptions,
  type LightingPreset,
  type QualityTier,
  type RenderOptions,
  type SupersampleOption,
} from '@bbk-cappuccino/scene';
import { Switch } from '@bbk-cappuccino/ui';
import { commands } from '@/bindings';
import { GpuSelectorSection } from '@/components/GpuSelectorSection';
import { KeymapEditorForm } from '@/components/KeymapEditorForm';
import {
  SettingsActionRow,
  SettingsCheckList,
  SettingsGroup,
  SettingsInfoRow,
  SettingsNavRow,
  type SettingsSubpageId,
} from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES, type LocalePreference } from '@/i18n';
import { useAppStore, useResolvedLocale } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';
import type { ThemePreference } from '@/types';

type BooleanRenderKey = 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'agxOutput' | 'bloom';

const OPEN_SOURCE_REPOS = [
  {
    id: 'desktop',
    license: 'GPL-3.0-or-later',
    url: 'https://github.com/rainafter-labs/bbk-cappuccino-desktop',
  },
  {
    id: 'emulator',
    license: 'GPL-2.0-only',
    url: 'https://github.com/rainafter-labs/bbk-cappuccino-emulator',
  },
  {
    id: 'blender',
    license: 'GPL-2.0-or-later / CC-BY-SA-4.0 / OFL-1.1',
    url: 'https://github.com/rainafter-labs/bbk-cappuccino-blender',
  },
] as const;

function openRepositoryUrl(url: string): void {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (isTauri) {
    void commands.openExternalUrl(url).catch(() => {});
    return;
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export interface SettingsBodySectionsProps {
  highlightAnchor?: string | null;
  subpage: SettingsSubpageId | null;
  onNavigateSubpage: (subpage: SettingsSubpageId) => void;
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
  section: 'general' | 'display' | 'input';
}

/** 偏好设置详情内容（通用、显示与画质、键位与手柄；除 Switch 外全部采用 iOS 原生二级页与 Inset-Grouped 行） */
export function SettingsBodySections({
  highlightAnchor,
  subpage,
  onNavigateSubpage,
  onRefreshGpuStatus,
  onRestartApp,
  section,
}: SettingsBodySectionsProps) {
  const localePref = useAppStore((s) => s.locale);
  const locale = useResolvedLocale();
  const theme = useAppStore((s) => s.theme);
  const quality = useAppStore((s) => s.quality);
  const renderOptions = useAppStore((s) => s.renderOptions);
  const lightingPreset = useAppStore((s) => s.lightingPreset);
  const studioBackdrop = useAppStore((s) => s.studioBackdrop);
  const showHudHint = useAppStore((s) => s.showHudHint);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const runtimeInfo = useEmulatorStore((s) => s.runtimeInfo);
  const appVersion = runtimeInfo?.appVersion ?? (typeof APP_BUILD_VERSION === 'string' ? APP_BUILD_VERSION : '0.0.0');

  const t = MESSAGES[locale];
  const presetDefaults = getDefaultRenderOptions(quality);
  const isCustomRender = !areRenderOptionsEqual(renderOptions, presetDefaults);

  const renderToggleItems: ReadonlyArray<{ key: BooleanRenderKey; label: string; desc: string }> = [
    { key: 'hdrOffscreen', label: t.renderHdrOffscreen, desc: t.renderHdrOffscreenDesc },
    { key: 'msaa', label: t.renderMsaa, desc: t.renderMsaaDesc },
    { key: 'gtao', label: t.renderGtao, desc: t.renderGtaoDesc },
    { key: 'smaa', label: t.renderSmaa, desc: t.renderSmaaDesc },
    { key: 'agxOutput', label: t.renderAgxOutput, desc: t.renderAgxOutputDesc },
    { key: 'bloom', label: t.renderBloom, desc: t.renderBloomDesc },
  ];

  const qualityLabels: Record<QualityTier, string> = {
    low: t.qualityLow,
    high: t.qualityHigh,
    ultra: t.qualityUltra,
  };

  const lightingLabels: Record<LightingPreset, string> = {
    studio: t.lightingStudio,
    warm: t.lightingWarm,
  };

  const supersampleLabels: Record<SupersampleOption, string> = {
    auto: t.renderSupersampleAuto,
    '1x': '1×',
    '1.25x': '1.25×',
    '1.5x': '1.5×',
  };

  const themeLabels: Record<ThemePreference, string> = {
    system: t.themeSystem,
    light: t.themeLight,
    dark: t.themeDark,
  };

  const toggleRenderFlag = (key: BooleanRenderKey, checked: boolean) => {
    const next: RenderOptions = {
      ...renderOptions,
      [key]: checked,
    };
    updatePrefs({ renderOptions: next });
  };

  if (section === 'input') {
    return (
      <KeymapEditorForm subpage={subpage} highlightAnchor={highlightAnchor} onNavigateSubpage={onNavigateSubpage} />
    );
  }

  if (section === 'general') {
    if (subpage === 'language') {
      return (
        <section className="ios-group">
          <SettingsCheckList<LocalePreference>
            ariaLabel={t.language}
            value={localePref}
            onChange={(next) => updatePrefs({ locale: next }, true)}
            options={[
              { value: 'system', label: t.languageSystem },
              { value: 'zh-CN', label: '简体中文' },
              { value: 'en-US', label: 'English' },
            ]}
          />
        </section>
      );
    }

    if (subpage === 'theme') {
      return (
        <section className="ios-group">
          <SettingsCheckList<ThemePreference>
            ariaLabel={t.themeLabel}
            value={theme}
            onChange={(next) => updatePrefs({ theme: next }, true)}
            options={[
              { value: 'light', label: t.themeLight },
              { value: 'dark', label: t.themeDark },
              { value: 'system', label: t.themeSystem },
            ]}
          />
        </section>
      );
    }

    if (subpage === 'about') {
      const repoLabels = {
        desktop: t.aboutDesktopAppLabel,
        emulator: t.aboutEmulatorCoreLabel,
        blender: t.aboutModelAssetsLabel,
      } as const;
      return (
        <SettingsGroup title={t.aboutLicensesGroupTitle} footer={t.aboutBody}>
          {OPEN_SOURCE_REPOS.map((repo) => (
            <SettingsNavRow
              key={repo.id}
              label={repoLabels[repo.id]}
              value={repo.license}
              mono
              title={repo.url}
              onClick={() => openRepositoryUrl(repo.url)}
            />
          ))}
        </SettingsGroup>
      );
    }

    return (
      <>
        <SettingsGroup
          title={t.generalSettings}
          anchor="general-preferences"
          highlighted={highlightAnchor === 'general-preferences'}
        >
          <SettingsNavRow
            label={t.language}
            value={localePref === 'system' ? t.languageSystem : localePref === 'zh-CN' ? '简体中文' : 'English'}
            onClick={() => onNavigateSubpage('language')}
          />
          <SettingsNavRow label={t.themeLabel} value={themeLabels[theme]} onClick={() => onNavigateSubpage('theme')} />
          <Switch
            size="sm"
            labelSide="left"
            color="#34c759"
            label={t.showHudHintLabel}
            description={t.showHudHintDesc}
            checked={showHudHint}
            onChange={(checked) => updatePrefs({ showHudHint: checked })}
          />
        </SettingsGroup>

        <SettingsGroup
          title={t.aboutAppGroupTitle}
          anchor="general-about"
          highlighted={highlightAnchor === 'general-about'}
        >
          <SettingsNavRow label={t.aboutTitle} value="GPL-3.0-or-later" onClick={() => onNavigateSubpage('about')} />
          <SettingsInfoRow label={t.appVersionLabel} value={`v${appVersion}`} mono />
        </SettingsGroup>
      </>
    );
  }

  // 显示与画质二级页面
  if (subpage === 'quality') {
    return (
      <section className="ios-group">
        <SettingsCheckList<QualityTier>
          ariaLabel={t.quality}
          value={quality}
          onChange={(next) => updatePrefs({ quality: next })}
          options={[
            { value: 'low', label: t.qualityLow },
            { value: 'high', label: t.qualityHigh },
            { value: 'ultra', label: t.qualityUltra },
          ]}
        />
        <p className="ios-group-footer">{t.displayFooterHint}</p>
      </section>
    );
  }

  if (subpage === 'lighting') {
    return (
      <section className="ios-group">
        <SettingsCheckList<LightingPreset>
          ariaLabel={t.lighting}
          value={lightingPreset}
          onChange={(next) => updatePrefs({ lightingPreset: next })}
          options={[
            { value: 'studio', label: t.lightingStudio },
            { value: 'warm', label: t.lightingWarm },
          ]}
        />
      </section>
    );
  }

  if (subpage === 'supersample') {
    return (
      <section className="ios-group">
        <SettingsCheckList<SupersampleOption>
          ariaLabel={t.renderSupersample}
          value={renderOptions.supersample}
          onChange={(next) => updatePrefs({ renderOptions: { ...renderOptions, supersample: next } })}
          options={[
            { value: 'auto', label: t.renderSupersampleAuto },
            { value: '1x', label: '1×' },
            { value: '1.25x', label: '1.25×' },
            { value: '1.5x', label: '1.5×' },
          ]}
        />
      </section>
    );
  }

  if (subpage === 'gpu') {
    return <GpuSelectorSection mode="subpage" onRefreshGpuStatus={onRefreshGpuStatus} onRestartApp={onRestartApp} />;
  }

  return (
    <>
      <SettingsGroup
        title={t.sceneSettings}
        anchor="display-scene"
        highlighted={highlightAnchor === 'display-scene'}
        footer={t.displayFooterHint}
      >
        <SettingsNavRow label={t.quality} value={qualityLabels[quality]} onClick={() => onNavigateSubpage('quality')} />
        <SettingsNavRow
          label={t.lighting}
          value={lightingLabels[lightingPreset]}
          onClick={() => onNavigateSubpage('lighting')}
        />
        <Switch
          size="sm"
          labelSide="left"
          color="#34c759"
          checked={studioBackdrop}
          label={t.studioBackdropLabel}
          onChange={(checked) => updatePrefs({ studioBackdrop: checked })}
        />
      </SettingsGroup>

      <GpuSelectorSection
        mode="summary"
        highlightAnchor={highlightAnchor}
        onOpenSubpage={() => onNavigateSubpage('gpu')}
        onRefreshGpuStatus={onRefreshGpuStatus}
        onRestartApp={onRestartApp}
      />

      <SettingsGroup
        title={t.renderOptionsTitle}
        anchor="display-render"
        highlighted={highlightAnchor === 'display-render'}
      >
        <SettingsNavRow
          label={t.renderSupersample}
          value={supersampleLabels[renderOptions.supersample]}
          onClick={() => onNavigateSubpage('supersample')}
        />
        {renderToggleItems.map((item) => (
          <Switch
            key={item.key}
            size="sm"
            labelSide="left"
            color="#34c759"
            label={item.label}
            description={item.desc}
            checked={renderOptions[item.key]}
            onChange={(checked) => toggleRenderFlag(item.key, checked)}
          />
        ))}
        <SettingsActionRow
          label={t.renderResetPreset}
          tone="accent"
          align="center"
          disabled={!isCustomRender}
          onClick={() => updatePrefs({ renderOptions: presetDefaults })}
        />
      </SettingsGroup>
    </>
  );
}
