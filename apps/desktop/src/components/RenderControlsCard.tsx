import { SettingsActionRow, SettingsGroup } from '@/components/settings/IosSettingsPrimitives';
import { MESSAGES, type Locale } from '@/i18n';

export interface RenderControlsCardProps {
  t: (typeof MESSAGES)[Locale];
  benchmarkSpin: boolean;
  highlightAnchor?: string | null;
  onRunBench: () => void;
}

/** 渲染 5 秒 3D 旋转性能基准测试触发分组 */
export function RenderControlsCard({ t, benchmarkSpin, highlightAnchor, onRunBench }: RenderControlsCardProps) {
  return (
    <SettingsGroup
      title={t.benchLabel}
      anchor="diagnostics-bench"
      highlighted={highlightAnchor === 'diagnostics-bench'}
    >
      <SettingsActionRow
        label={benchmarkSpin ? t.benchRunning : t.runBench}
        tone="accent"
        disabled={benchmarkSpin}
        onClick={onRunBench}
      />
    </SettingsGroup>
  );
}
