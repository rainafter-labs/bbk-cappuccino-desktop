import type { LucideIcon } from 'lucide-react';
import { BatteryCharging, Cpu, Gauge, Keyboard, Settings, Sun } from '@/components/icons/settingsIcons';
import type { SettingsTab } from '@/types';

interface BadgeSpec {
  tintBg: string;
  stroke: string;
  Icon: LucideIcon;
}

const BADGE_SPECS: Record<SettingsTab, BadgeSpec> = {
  peripherals: { tintBg: 'rgba(52, 199, 89, 0.14)', stroke: '#24a148', Icon: BatteryCharging },
  firmware: { tintBg: 'rgba(88, 86, 214, 0.14)', stroke: '#5856d6', Icon: Cpu },
  general: { tintBg: 'rgba(110, 110, 115, 0.14)', stroke: '#5c5c60', Icon: Settings },
  display: { tintBg: 'rgba(0, 122, 255, 0.14)', stroke: '#007aff', Icon: Sun },
  input: { tintBg: 'rgba(255, 149, 0, 0.15)', stroke: '#d97706', Icon: Keyboard },
  diagnostics: { tintBg: 'rgba(48, 176, 199, 0.15)', stroke: '#0e8aa3', Icon: Gauge },
};

/**
 * Apple 设置左侧分类 24×24 圆角图标徽章。
 * // Why: GlassLens 的 paintOptions 会将使用 currentColor 的 SVG 按文字选中色重绘；
 * // 此处显式向 Lucide 图标传入语义色 color，确保液态透镜滑过图标时保留原色折射。
 */
export function SettingsIconBadge({ tab, size = 'md' }: { tab: SettingsTab; size?: 'sm' | 'md' }) {
  const { tintBg, stroke, Icon } = BADGE_SPECS[tab];
  const boxClass = size === 'sm' ? 'size-6 rounded-[7px]' : 'size-[26px] rounded-[8px]';
  const iconSize = size === 'sm' ? 14 : 16;

  return (
    <span
      aria-hidden="true"
      className={`relative z-20 inline-flex shrink-0 items-center justify-center ${boxClass}`}
      style={{ backgroundColor: tintBg }}
    >
      <Icon size={iconSize} color={stroke} strokeWidth={2} aria-hidden="true" />
    </span>
  );
}
