import { PanelButton, PanelSelect, StatusNotice, StatusText } from '@bbk-cappuccino/ui';
import { MESSAGES } from '@/i18n';
import { flushAppPrefsNow, getAppStoreSnapshot, useAppStore } from '@/stores/useAppStore';
import { useEmulatorStore } from '@/stores/useEmulatorStore';

export interface GpuSelectorSectionProps {
  onRefreshGpuStatus?: () => Promise<unknown>;
  onRestartApp?: () => Promise<void>;
}

/**
 * 多显卡选择器（仅当检测到多块物理 GPU 时显示）。
 * // Why: WebView 启动后无法安全热迁移 GPU 上下文，变更后持久化并引导一键重启生效。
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
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.gpuSectionTitle}</h3>
      </div>
      <div className="lg-group-list">
        <PanelSelect
          layout="stack"
          label={t.gpuAdapterLabel}
          value={gpuPreference}
          options={options}
          onValueChange={(id) => {
            if (id) void handleSelectGpu(id);
          }}
        />
        <div className="lg-row-stack">
          <small className="muted-subtitle">{t.gpuSectionSubtitle}</small>
          {selected && (
            <div className="lg-action-row">
              <small className="mono-small">
                {selected.vendor}
                {selected.driver ? ` · ${selected.driver}` : ''}
              </small>
              <StatusText tone="neutral">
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
        </div>
      </div>

      {needsRestart && (
        <StatusNotice
          tone="warn"
          actions={
            onRestartApp ? (
              <PanelButton size="sm" variant="solid" onClick={() => void onRestartApp()}>
                {t.gpuRestartNow}
              </PanelButton>
            ) : undefined
          }
        >
          {t.gpuRestartBanner}
        </StatusNotice>
      )}
    </section>
  );
}
