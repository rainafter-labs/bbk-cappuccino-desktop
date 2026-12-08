import { useMemo } from 'react';
import { Container, Image } from '@react-three/uikit';
import { getCjkLabelTexture } from '@/panel/cjkLabelCache';
import type { AcrylicPanelTab } from '@/types';

export interface AcrylicLabelProps {
  text: string;
  fontSize?: number;
  color?: string;
  fontWeight?: 'normal' | 'medium' | 'bold';
  maxWidth?: number;
}

/** 渲染高清晰度中文/混合标签（内部自动复用 CanvasTexture LRU 缓存） */
export function AcrylicLabel({
  text,
  fontSize = 14,
  color = '#eef4ff',
  fontWeight = 'medium',
  maxWidth,
}: AcrylicLabelProps) {
  const entry = useMemo(
    () => getCjkLabelTexture({ text, fontSize, color, fontWeight, maxWidth }),
    [text, fontSize, color, fontWeight, maxWidth],
  );
  if (!entry) return null;
  return (
    <Image
      src={entry.texture}
      width={entry.logicalWidth}
      height={entry.logicalHeight}
      objectFit="fill"
      keepAspectRatio={false}
    />
  );
}

export interface AcrylicButtonProps {
  label: string;
  active?: boolean;
  tone?: 'default' | 'primary' | 'danger' | 'ok';
  disabled?: boolean;
  onClick?: () => void;
  fontSize?: number;
}

/** 磨砂亚克力 3D 交互按钮 */
export function AcrylicButton({
  label,
  active = false,
  tone = 'default',
  disabled = false,
  onClick,
  fontSize = 13,
}: AcrylicButtonProps) {
  const bgColor = disabled
    ? '#2b3446'
    : active
      ? '#f0923b'
      : tone === 'primary'
        ? '#e5832e'
        : tone === 'danger'
          ? '#a93b3b'
          : tone === 'ok'
            ? '#2f7f5f'
            : '#344156';
  const borderColor = active ? '#ffbe7d' : '#738bb0';
  const textColor = disabled ? '#8d9cb5' : active || tone === 'primary' ? '#121720' : '#f0f5ff';

  return (
    <Container
      paddingX={12}
      paddingY={6}
      borderRadius={7}
      borderWidth={1}
      borderColor={borderColor}
      backgroundColor={bgColor}
      opacity={disabled ? 0.58 : 0.92}
      alignItems="center"
      justifyContent="center"
      cursor={disabled ? 'default' : 'pointer'}
      onClick={disabled ? undefined : onClick}
    >
      <AcrylicLabel text={label} fontSize={fontSize} color={textColor} fontWeight={active ? 'bold' : 'medium'} />
    </Container>
  );
}

export interface AcrylicToggleRowProps {
  label: string;
  valueLabel: string;
  checked: boolean;
  onToggle: () => void;
}

/** 带状态胶囊的双态切换行 */
export function AcrylicToggleRow({ label, valueLabel, checked, onToggle }: AcrylicToggleRowProps) {
  return (
    <Container
      flexDirection="row"
      alignItems="center"
      justifyContent="space-between"
      paddingX={10}
      paddingY={7}
      borderRadius={8}
      backgroundColor="#263142"
      borderWidth={1}
      borderColor={checked ? '#e58d3c' : '#536888'}
      opacity={0.9}
      cursor="pointer"
      onClick={onToggle}
    >
      <AcrylicLabel text={label} fontSize={13} color="#e7effc" />
      <AcrylicButton label={valueLabel} active={checked} tone={checked ? 'ok' : 'default'} onClick={onToggle} />
    </Container>
  );
}

export interface AcrylicStepperRowProps {
  label: string;
  displayValue: string;
  onDec: () => void;
  onInc: () => void;
}

/** 步进微调控件行 */
export function AcrylicStepperRow({ label, displayValue, onDec, onInc }: AcrylicStepperRowProps) {
  return (
    <Container
      flexDirection="row"
      alignItems="center"
      justifyContent="space-between"
      paddingX={10}
      paddingY={6}
      borderRadius={8}
      backgroundColor="#263142"
      borderWidth={1}
      borderColor="#536888"
      opacity={0.9}
    >
      <AcrylicLabel text={label} fontSize={13} color="#e7effc" />
      <Container flexDirection="row" alignItems="center" gap={8}>
        <AcrylicButton label="−" onClick={onDec} />
        <AcrylicLabel text={displayValue} fontSize={13} color="#ffcb94" fontWeight="bold" />
        <AcrylicButton label="+" onClick={onInc} />
      </Container>
    </Container>
  );
}

export interface AcrylicTabBarProps {
  activeTab: AcrylicPanelTab;
  locale: 'zh-CN' | 'en-US';
  onSelect: (tab: AcrylicPanelTab) => void;
}

const TAB_ITEMS: ReadonlyArray<{ id: AcrylicPanelTab; zh: string; en: string }> = [
  { id: 'run', zh: '运行', en: 'Run' },
  { id: 'storage', zh: '存储', en: 'SD' },
  { id: 'camera', zh: '相机', en: 'Cam' },
  { id: 'power', zh: '电源', en: 'Pwr' },
  { id: 'network', zh: '网络', en: 'Net' },
  { id: 'scene', zh: '书桌', en: 'Desk' },
  { id: 'keymap', zh: '键位', en: 'Keys' },
];

/** 立牌顶部 7 页签导航栏 */
export function AcrylicTabBar({ activeTab, locale, onSelect }: AcrylicTabBarProps) {
  const isZh = locale === 'zh-CN';
  return (
    <Container flexDirection="row" flexWrap="wrap" gap={5}>
      {TAB_ITEMS.map((item) => (
        <AcrylicButton
          key={item.id}
          label={isZh ? item.zh : item.en}
          active={activeTab === item.id}
          fontSize={12}
          onClick={() => onSelect(item.id)}
        />
      ))}
    </Container>
  );
}
