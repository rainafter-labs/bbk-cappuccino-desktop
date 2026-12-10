import { StatusText, Action, SettingSelect, StatusNotice } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { flushAppPrefsNow, getAppStoreSnapshot, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface GpuSelectorSectionProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
}

/**
 * 多显卡适配器选择器（仅当检测到超过一块物理 GPU 时显示，单卡设备自动隐藏不干扰界面）。
 * // Why: Linux/Windows WebView 启动后无法安全热迁移 GPU 驱动上下文，变更后持久化并引导一键干净重启。
 */
export function GpuSelectorSection({ onRefreshGpuStatus, onRestartApp }: GpuSelectorSectionProps) {
  const locale = useAppStore((s) => s.locale);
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
  const options = [
    { value: 'auto', label: t.gpuAutoOption },
    ...(!selected && gpuPreference !== 'auto' ? [{ value: gpuPreference, label: gpuPreference }] : []),
    ...gpuStatus.adapters.map((adapter) => ({
      value: adapter.id,
      label: adapter.name,
    })),
  ];

  return (
    <section className="glass-section">
      <SettingSelect
        label={t.gpuSectionTitle}
        value={gpuPreference}
        options={options}
        onChange={(id) => void handleSelectGpu(id)}
      />
      <small className="muted-subtitle">{t.gpuSectionSubtitle}</small>
      {selected && (
        <div className="row">
          <small className="mono-small">
            {selected.vendor} · {selected.id}
            {selected.driver ? ` · ${selected.driver}` : ''}
          </small>
          <StatusText tone={selected.kind === 'discrete' ? 'accent' : 'neutral'}>
            {selected.kind === 'discrete'
              ? t.gpuBadgeDiscrete
              : selected.kind === 'integrated'
                ? t.gpuBadgeIntegrated
                : selected.kind}
          </StatusText>
          {selected.id === gpuStatus.appliedGpuId && (
            <StatusText tone="ok" dot>
              {t.gpuActiveTag}
            </StatusText>
          )}
        </div>
      )}

      {needsRestart && (
        <StatusNotice tone="warn">
          <div className="section-header-row">
            <span>{t.gpuRestartBanner}</span>
            {onRestartApp && (
              <Action size="sm" emphasis="primary" onClick={() => void onRestartApp()}>
                {t.gpuRestartNow}
              </Action>
            )}
          </div>
        </StatusNotice>
      )}
    </section>
  );
}
