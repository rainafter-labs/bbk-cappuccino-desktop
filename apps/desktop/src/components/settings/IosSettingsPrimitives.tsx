import type { CSSProperties, ReactNode } from 'react';
import { Check, ChevronRight } from '@/components/icons/settingsIcons';

export type SettingsSubpageId =
  | 'language'
  | 'about'
  | 'quality'
  | 'lighting'
  | 'gpu'
  | 'supersample'
  | 'keymap-preset'
  | 'firmware-detail'
  | 'sd-card'
  | 'transport-mode'
  | 'kernel-controls'
  | 'logs';

export interface SettingsGroupProps {
  title?: string;
  footer?: ReactNode;
  anchor?: string;
  highlighted?: boolean;
  children: ReactNode;
}

/** iOS 设置 Inset-Grouped 卡片分组（顶部灰标 + 纯白圆角列表卡 + 底部灰注） */
export function SettingsGroup({ title, footer, anchor, highlighted, children }: SettingsGroupProps) {
  return (
    <section
      className="ios-group"
      data-settings-anchor={anchor}
      data-settings-highlight={highlighted ? 'true' : undefined}
    >
      {title && (
        <div className="ios-group-header">
          <h3 className="ios-group-title">{title}</h3>
        </div>
      )}
      <div className="ios-group-card">{children}</div>
      {footer && <p className="ios-group-footer">{footer}</p>}
    </section>
  );
}

export interface SettingsNavRowProps {
  label: string;
  description?: string;
  value?: ReactNode;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}

/** iOS 设置导航行：左标题（可选副标题）+ 右当前值与 `>` 箭头，点击推入二级子页 */
export function SettingsNavRow({ label, description, value, disabled, title, onClick }: SettingsNavRowProps) {
  return (
    <button type="button" className="ios-row ios-row-interactive" disabled={disabled} title={title} onClick={onClick}>
      <span className="ios-row-leading">
        <span className="ios-row-label">{label}</span>
        {description && <span className="ios-row-desc">{description}</span>}
      </span>
      <span className="ios-row-trailing">
        {value !== undefined && value !== null && <span className="ios-row-value">{value}</span>}
        <ChevronRight size={16} strokeWidth={2} className="ios-row-chevron" aria-hidden="true" />
      </span>
    </button>
  );
}

export interface SettingsCheckOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  badge?: ReactNode;
  disabled?: boolean;
}

export interface SettingsCheckListProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: readonly SettingsCheckOption<T>[];
  onChange: (value: T) => void;
}

/** iOS 二级页单选列表：点击即时更新选中态并在右侧展示蓝色勾选标记 */
export function SettingsCheckList<T extends string>({
  ariaLabel,
  value,
  options,
  onChange,
}: SettingsCheckListProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="ios-group-card">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            className="ios-row ios-row-interactive"
            onClick={() => onChange(option.value)}
          >
            <span className="ios-row-leading">
              <span className="ios-row-label-wrap">
                <span className="ios-row-label">{option.label}</span>
                {option.badge}
              </span>
              {option.description && <span className="ios-row-desc">{option.description}</span>}
            </span>
            <span className="ios-check-slot" aria-hidden="true">
              {selected && <Check size={17} strokeWidth={2.5} className="ios-check-icon" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface SettingsActionRowProps {
  label: string;
  description?: string;
  trailing?: ReactNode;
  tone?: 'accent' | 'danger' | 'neutral';
  align?: 'left' | 'center';
  disabled?: boolean;
  onClick: () => void;
}

/** iOS 设置列表内操作按钮行（纯文字语义色，无玻璃边框与多余胶囊包裹） */
export function SettingsActionRow({
  label,
  description,
  trailing,
  tone = 'accent',
  align = 'left',
  disabled,
  onClick,
}: SettingsActionRowProps) {
  return (
    <button
      type="button"
      className="ios-row ios-row-interactive ios-action-row"
      data-tone={tone}
      data-align={align}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="ios-row-leading">
        <span className="ios-action-label">{label}</span>
        {description && <span className="ios-row-desc">{description}</span>}
      </span>
      {trailing && <span className="ios-row-trailing">{trailing}</span>}
    </button>
  );
}

export interface SettingsInfoRowProps {
  label: string;
  description?: string;
  value: ReactNode;
  mono?: boolean;
  title?: string;
}

/** iOS 设置只读键值/状态行 */
export function SettingsInfoRow({ label, description, value, mono, title }: SettingsInfoRowProps) {
  return (
    <div className="ios-row" title={title}>
      <div className="ios-row-leading">
        <span className="ios-row-label">{label}</span>
        {description && <span className="ios-row-desc">{description}</span>}
      </div>
      <div className={mono ? 'ios-row-value ios-row-mono' : 'ios-row-value'}>{value}</div>
    </div>
  );
}

export interface IosGreenSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  ariaLabel: string;
  onChange: (value: number) => void;
}

/** 单行 iOS 风格真实绿色滑动条（纯原生 range，无 WebGL 玻璃组件冗余） */
export function IosGreenSlider({ value, min, max, step = 1, ariaLabel, onChange }: IosGreenSliderProps) {
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  return (
    <input
      type="range"
      className="ios-green-slider"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={clamped}
      style={{ '--slider-pct': `${pct}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
