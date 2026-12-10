import type { ButtonHTMLAttributes, ReactNode } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select';
import { Switch, type SwitchProps } from '@/components/liquid-glass/controls/Switch';
import { defaultPopupContainer } from '@/components/liquid-glass/glass-popup';

export type PanelButtonVariant = 'quiet' | 'solid' | 'destructive' | 'ghost';
export type PanelButtonSize = 'xs' | 'sm' | 'md';

export interface PanelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PanelButtonVariant;
  size?: PanelButtonSize;
}

const BUTTON_VARIANTS: Record<PanelButtonVariant, string> = {
  quiet: 'bg-black/[0.06] text-neutral-900 hover:bg-black/[0.11]',
  solid: 'bg-[#007aff] text-white hover:bg-[#006be0]',
  destructive: 'bg-black/[0.06] text-[#ff3b30] hover:bg-[#ff3b30]/12',
  ghost: 'bg-transparent text-neutral-600 hover:bg-black/[0.06] hover:text-neutral-900',
};

const BUTTON_SIZES: Record<PanelButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[12px]',
  sm: 'h-8 px-3.5 text-[13px]',
  md: 'h-9 px-4 text-[13.5px]',
};

/**
 * 弹窗/面板内部使用的轻量胶囊按钮。
 * // Why: GlassDialog 标记了 data-glass-skip，在弹窗内嵌套 WebGL GlassButton 会穿透卡片采样底层 3D 画面，
 * // 因此面板内部统一采用与 GlassDialogClose 同源的无折射半透明胶囊按钮。
 */
export function PanelButton({
  variant = 'quiet',
  size = 'sm',
  type = 'button',
  className = '',
  ...rest
}: PanelButtonProps) {
  return (
    <button
      data-glass-pick=""
      type={type}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition-[background-color,color,transform,opacity] duration-150 outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${BUTTON_SIZES[size]} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}

export interface PanelSelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

export interface PanelSelectProps {
  label: ReactNode;
  options: PanelSelectOption[];
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  /** row：左标签右控件（默认）；stack：上标签下全宽控件（适合显卡名等长选项） */
  layout?: 'row' | 'stack';
  className?: string;
}

/**
 * 弹窗/面板内部使用的轻量下拉选择器（基于 @ui-sdk/react/select）。
 * // Why: 避免 GlassSelect 的 WebGL 触发器穿透 GlassDialog 采样到深色 3D 场景，同时保持键盘导航、顶层弹出与紧凑排版。
 */
export function PanelSelect({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  name,
  layout = 'row',
  className = '',
}: PanelSelectProps) {
  const controlled = value !== undefined ? { value } : {};
  const initial = defaultValue !== undefined ? { defaultValue } : {};
  const isStack = layout === 'stack';

  return (
    <Select
      container={defaultPopupContainer()}
      {...controlled}
      {...initial}
      onValueChange={(next: unknown) => onValueChange?.((next as string | null) ?? null)}
      placeholder={placeholder}
      disabled={disabled}
      name={name}
    >
      <div
        className={
          isStack
            ? `flex w-full flex-col gap-1.5 ${className}`
            : `flex w-full items-center justify-between gap-4 ${className}`
        }
      >
        <SelectLabel className="min-w-0 text-[13px] font-medium text-neutral-900 select-none">{label}</SelectLabel>
        <SelectTrigger
          data-glass-pick=""
          className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-black/[0.08] bg-black/[0.05] px-3 text-[13px] font-medium text-neutral-900 transition-colors duration-150 outline-none select-none hover:bg-black/[0.09] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] disabled:cursor-not-allowed disabled:opacity-40 ${
            isStack ? 'h-9 w-full' : 'h-8 w-[176px] shrink-0'
          }`}
        >
          <SelectValue className="min-w-0 flex-1 truncate text-left" />
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-3.5 shrink-0 opacity-55"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </SelectTrigger>
      </div>
      <SelectContent
        data-glass-skip=""
        sideOffset={6}
        align={isStack ? 'start' : 'end'}
        className="z-[80] min-w-[var(--anchor-width)] rounded-2xl border border-black/[0.1] bg-white/95 p-1 text-[13px] text-neutral-900 shadow-[0_14px_34px_rgba(0,0,0,0.16)] backdrop-blur-xl transition-[opacity,transform] duration-150 outline-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0"
      >
        <SelectList className="lg-hide-scrollbar max-h-60 overflow-y-auto rounded-xl outline-none">
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className="flex min-h-8 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 font-medium text-neutral-900 outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-black/[0.07] data-[selected]:font-semibold"
            >
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              <SelectItemIndicator className="shrink-0 text-[#007aff]">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-3.5"
                >
                  <path d="M5 12.5 9.5 17 19 7.5" />
                </svg>
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  );
}

export type PanelSwitchProps = Omit<SwitchProps, 'labelSide'>;

/**
 * 弹窗/面板内部使用的左文右开关整行控件。
 * // Why: 上游 Switch 的 labelSide="left" 采用 inline-flex + flex-row-reverse 且无 justify-between，
 * // 在纵向容器中会被挤压右对齐；此处通过外壳固定左对齐标题、右对齐开关。
 */
export function PanelSwitch({ size = 'sm', ...rest }: PanelSwitchProps) {
  return (
    <div className="lg-switch-field">
      <Switch size={size} labelSide="left" {...rest} />
    </div>
  );
}
