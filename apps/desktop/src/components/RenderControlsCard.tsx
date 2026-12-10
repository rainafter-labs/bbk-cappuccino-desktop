import { GlassTabs, PanelButton } from '@bbk-cappuccino/ui';
import type { I518Variant } from '@bbk-cappuccino/device-i518';
import type { QualityTier } from '@bbk-cappuccino/scene';
import { MESSAGES, type Locale } from '@/i18n';

export interface RenderControlsCardProps {
  t: (typeof MESSAGES)[Locale];
  variant: I518Variant;
  quality: QualityTier;
  benchmarkSpin: boolean;
  onVariantChange: (variant: I518Variant) => void;
  onQualityChange: (tier: QualityTier) => void;
  onRunBench: () => void;
}

/** 渲染机身配色、画质档位及 5 秒旋转基准触发分组 */
export function RenderControlsCard({
  t,
  variant,
  quality,
  benchmarkSpin,
  onVariantChange,
  onQualityChange,
  onRunBench,
}: RenderControlsCardProps) {
  return (
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.sceneSettings}</h3>
      </div>
      <div className="lg-group-list">
        <div className="lg-row">
          <span className="text-[13px] font-medium text-neutral-900">{t.variant}</span>
          <GlassTabs<I518Variant>
            size="sm"
            aria-label={t.variant}
            value={variant}
            onValueChange={onVariantChange}
            options={[
              { value: 'White', label: t.white },
              { value: 'Black', label: t.black },
            ]}
          />
        </div>
        <div className="lg-row">
          <span className="text-[13px] font-medium text-neutral-900">{t.quality}</span>
          <GlassTabs<QualityTier>
            size="sm"
            aria-label={t.quality}
            value={quality}
            onValueChange={onQualityChange}
            options={[
              { value: 'low', label: t.qualityLow },
              { value: 'high', label: t.qualityHigh },
              { value: 'ultra', label: t.qualityUltra },
            ]}
          />
        </div>
        <div className="lg-row">
          <span className="text-[13px] font-medium text-neutral-900">{t.benchLabel}</span>
          <PanelButton size="xs" onClick={onRunBench} disabled={benchmarkSpin}>
            {benchmarkSpin ? t.benchRunning : t.runBench}
          </PanelButton>
        </div>
      </div>
    </section>
  );
}
