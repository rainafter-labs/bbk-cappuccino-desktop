import { StatusText } from '@bbk-cappuccino/ui';
import {
  SettingsActionRow,
  SettingsCheckList,
  SettingsGroup,
  SettingsNavRow,
  type SettingsCheckOption,
} from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES } from '@/i18n';
import { flushAppPrefsNow, getAppStoreSnapshot, useAppStore, useResolvedLocale } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface GpuSelectorSectionProps {
  mode: 'summary' | 'subpage';
  highlightAnchor?: string | null;
  onOpenSubpage?: () => void;
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
}

/**
 * 多显卡选择器（仅当检测到多块物理 GPU 时显示）。
 * // Why: WebView 启动后无法安全热迁移 GPU 上下文，变更后持久化并引导一键重启生效。
 */
export function GpuSelectorSection({
  mode,
  highlightAnchor,
  onOpenSubpage,
  onRefreshGpuStatus,
  onRestartApp,
}: GpuSelectorSectionProps) {
  const locale = useResolvedLocale();
  const gpuPreference = useAppStore((s) => s.gpuPreference);
  const updatePrefs = useAppStore((s) => s.updatePrefs);
  const gpuStatus = useEmulatorStore((s) => s.gpuStatus);

  if (!gpuStatus || gpuStatus.adapters.length <= 1) {
    return null;
  }

  const t = MESSAGES[locale];
  const needsRestart = gpuStatus.needsRestart || gpuPreference !== gpuStatus.appliedGpuId;

  const handleSelectGpu = async (id: string) => {
    updatePrefs({ gpuPreference: id }, false);
    await flushAppPrefsNow(getAppStoreSnapshot());
    await onRefreshGpuStatus?.();
  };

  const selected = gpuStatus.adapters.find((adapter) => adapter.id === gpuPreference);
  const selectedLabel = gpuPreference === 'auto' ? t.gpuAutoOption : (selected?.name ?? gpuPreference);

  const kindLabels: Record<string, string> = {
    discrete: t.gpuBadgeDiscrete,
    integrated: t.gpuBadgeIntegrated,
  };

  if (mode === 'subpage') {
    const options: SettingsCheckOption<string>[] = [
      { value: 'auto', label: t.gpuAutoOption },
      ...(!selected && gpuPreference !== 'auto' ? [{ value: gpuPreference, label: gpuPreference }] : []),
      ...gpuStatus.adapters.map((adapter) => ({
        value: adapter.id,
        label: adapter.name,
        description: `${adapter.vendor}${adapter.driver ? ` · ${adapter.driver}` : ''} · ${
          kindLabels[adapter.kind] ?? adapter.kind
        }`,
        badge:
          adapter.id === gpuStatus.appliedGpuId ? (
            <StatusText tone="ok" dot>
              {t.gpuActiveTag}
            </StatusText>
          ) : undefined,
      })),
    ];

    return (
      <>
        <section className="ios-group">
          <SettingsCheckList<string>
            ariaLabel={t.gpuAdapterLabel}
            value={gpuPreference}
            options={options}
            onChange={(id) => {
              void handleSelectGpu(id);
            }}
          />
          <p className="ios-group-footer">{t.gpuSectionSubtitle}</p>
        </section>

        {needsRestart && onRestartApp && (
          <SettingsGroup footer={t.gpuRestartBanner}>
            <SettingsActionRow
              label={t.gpuRestartNow}
              tone="accent"
              align="center"
              onClick={() => void onRestartApp()}
            />
          </SettingsGroup>
        )}
      </>
    );
  }

  return (
    <SettingsGroup
      title={t.gpuSectionTitle}
      anchor="display-gpu"
      highlighted={highlightAnchor === 'display-gpu'}
      footer={needsRestart ? t.gpuRestartBanner : t.gpuSectionSubtitle}
    >
      <SettingsNavRow
        label={t.gpuAdapterLabel}
        description={
          selected
            ? `${selected.vendor}${selected.driver ? ` · ${selected.driver}` : ''} · ${
                kindLabels[selected.kind] ?? selected.kind
              }`
            : undefined
        }
        value={selectedLabel}
        onClick={() => onOpenSubpage?.()}
      />
      {needsRestart && onRestartApp && (
        <SettingsActionRow label={t.gpuRestartNow} tone="accent" align="center" onClick={() => void onRestartApp()} />
      )}
    </SettingsGroup>
  );
}
