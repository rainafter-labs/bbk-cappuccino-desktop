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
 * Apple 设置左侧分类 24×24 / 26×26 圆角图标徽章。
 * // Why: GlassLens 的 paintOptions 仅将普通元素 backgroundColor 绘制在 back 层，停稳磨砂态下只露出 front 层的 SVG 与文字；
 * // 将圆角背景 rect 与显式语义色 Lucide 图标合并为单个内联 SVG，确保不改动 Liquid Glass 源码即可在滑动与停稳全程保留图标背景色。
 */
export function SettingsIconBadge({ tab, size = 'md' }: { tab: SettingsTab; size?: 'sm' | 'md' }) {
  const { tintBg, stroke, Icon } = BADGE_SPECS[tab];
  const boxSize = size === 'sm' ? 24 : 26;
  const radius = size === 'sm' ? 7 : 8;
  const iconSize = size === 'sm' ? 14 : 16;
  const iconOffset = (boxSize - iconSize) / 2;

  return (
    <svg
      width={boxSize}
      height={boxSize}
      viewBox={`0 0 ${boxSize} ${boxSize}`}
      aria-hidden="true"
      className="relative z-20 shrink-0"
    >
      <rect width={boxSize} height={boxSize} rx={radius} fill={tintBg} />
      <Icon x={iconOffset} y={iconOffset} size={iconSize} color={stroke} strokeWidth={2} aria-hidden="true" />
    </svg>
  );
}
