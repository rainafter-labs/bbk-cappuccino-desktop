import { Action } from '@bbk-cappuccino/ui';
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
        <Action size="sm" aria-pressed={variant === 'White'} type="button" onClick={() => onVariantChange('White')}>
          {t.white}
        </Action>
        <Action size="sm" aria-pressed={variant === 'Black'} type="button" onClick={() => onVariantChange('Black')}>
          {t.black}
        </Action>
        {(['low', 'high', 'ultra', 'classic2d'] as const).map((tier) => (
          <Action
            size="sm"
            key={tier}
            aria-pressed={quality === tier}
            type="button"
            onClick={() => onQualityChange(tier)}
          >
            {tier === 'classic2d' ? t.qualityClassic2d : tier.toUpperCase()}
          </Action>
        ))}
      </div>
      <div className="row">
        <Action size="sm" aria-pressed={benchmarkSpin} type="button" onClick={onRunBench} disabled={benchmarkSpin}>
          {benchmarkSpin ? t.benchRunning : t.runBench}
        </Action>
      </div>
    </div>
  );
}
