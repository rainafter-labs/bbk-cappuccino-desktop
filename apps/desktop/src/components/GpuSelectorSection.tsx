import { Badge, Button, NoticeBanner } from '@bbk-cappuccino/ui';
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

  return (
    <section className="wizard-section">
      <div className="section-header-row">
        <div>
          <h3>{t.gpuSectionTitle}</h3>
          <small className="muted-subtitle">{t.gpuSectionSubtitle}</small>
        </div>
      </div>

      <div className="gpu-adapter-list">
        <button
          type="button"
          className={`gpu-adapter-row ${gpuPreference === 'auto' ? 'selected' : ''}`}
          onClick={() => void handleSelectGpu('auto')}
        >
          <span className="gpu-adapter-name">{t.gpuAutoOption}</span>
          <span className="gpu-adapter-badges">
            {gpuStatus.appliedGpuId === 'auto' && <Badge tone="ok">{t.gpuActiveTag}</Badge>}
          </span>
        </button>

        {gpuStatus.adapters.map((adapter) => {
          const isSelected = gpuPreference === adapter.id;
          const isApplied = gpuStatus.appliedGpuId === adapter.id;
          const kindLabel =
            adapter.kind === 'discrete'
              ? t.gpuBadgeDiscrete
              : adapter.kind === 'integrated'
                ? t.gpuBadgeIntegrated
                : adapter.kind;
          return (
            <button
              key={adapter.id}
              type="button"
              className={`gpu-adapter-row ${isSelected ? 'selected' : ''}`}
              onClick={() => void handleSelectGpu(adapter.id)}
            >
              <div className="gpu-adapter-meta">
                <span className="gpu-adapter-name">{adapter.name}</span>
                <span className="mono-small">
                  {adapter.vendor} · {adapter.id}
                  {adapter.driver ? ` · ${adapter.driver}` : ''}
                </span>
              </div>
              <span className="gpu-adapter-badges">
                <Badge tone={adapter.kind === 'discrete' ? 'accent' : 'neutral'}>{kindLabel}</Badge>
                {isApplied && <Badge tone="ok">{t.gpuActiveTag}</Badge>}
              </span>
            </button>
          );
        })}
      </div>

      {needsRestart && (
        <NoticeBanner tone="warn">
          <div className="section-header-row">
            <span>{t.gpuRestartBanner}</span>
            {onRestartApp && (
              <Button size="sm" variant="primary" onClick={() => void onRestartApp()}>
                {t.gpuRestartNow}
              </Button>
            )}
          </div>
        </NoticeBanner>
      )}
    </section>
  );
}
