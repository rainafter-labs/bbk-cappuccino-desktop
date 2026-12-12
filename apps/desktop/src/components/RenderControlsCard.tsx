import { PanelButton } from '@bbk-cappuccino/ui';
import { MESSAGES, type Locale } from '@/i18n';

export interface RenderControlsCardProps {
  t: (typeof MESSAGES)[Locale];
  benchmarkSpin: boolean;
  onRunBench: () => void;
}

/** 渲染 5 秒 3D 旋转性能基准测试触发分组（机身配色与画质统一收口在视图菜单与「显示」页签） */
export function RenderControlsCard({ t, benchmarkSpin, onRunBench }: RenderControlsCardProps) {
  return (
    <section className="lg-group">
      <div className="lg-group-header">
        <h3 className="lg-group-title">{t.benchLabel}</h3>
      </div>
      <div className="lg-group-list">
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
