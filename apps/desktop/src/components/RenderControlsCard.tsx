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

/** 渲染机身配色、画质档位及 5 秒旋转基准触发卡片 */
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
    <div className="card">
      <div className="card-title">
        {t.variant} / {t.quality}
      </div>
      <div className="row">
        <button
          className={`btn ${variant === 'White' ? 'active' : ''}`}
          type="button"
          onClick={() => onVariantChange('White')}
        >
          {t.white}
        </button>
        <button
          className={`btn ${variant === 'Black' ? 'active' : ''}`}
          type="button"
          onClick={() => onVariantChange('Black')}
        >
          {t.black}
        </button>
        {(['low', 'high', 'ultra', 'classic2d'] as const).map((tier) => (
          <button
            key={tier}
            className={`btn ${quality === tier ? 'active' : ''}`}
            type="button"
            onClick={() => onQualityChange(tier)}
          >
            {tier === 'classic2d' ? t.qualityClassic2d : tier.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="row">
        <button
          className={`btn ${benchmarkSpin ? 'active' : ''}`}
          type="button"
          onClick={onRunBench}
          disabled={benchmarkSpin}
        >
          {benchmarkSpin ? t.benchRunning : t.runBench}
        </button>
      </div>
    </div>
  );
}
