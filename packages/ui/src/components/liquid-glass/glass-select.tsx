'use client'

// GlassSelect — a select whose list is one body of liquid glass with its trigger: it swells out
// of the whole button, holds on by a neck that thins and snaps, and closes by the same motion
// played backwards (GlassPopup, `glass-popup.tsx`).
//
//   <GlassSelect label="Role" placeholder="Pick a role" options={[{ value: 'admin', label: 'Admin' }]} />
//
// UI SDK owns the behaviour (keyboard, typeahead, focus, the top layer, positioning, ARIA); the
// kit's engine owns the material. Needs @ui-sdk/core and @ui-sdk/react.
// Without WebGL2 it is a plain frosted list.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import type { CSSProperties, ReactNode } from 'react'

import type { GlassTempo } from './engine'
import type { GlassMaterial } from './glass-layer'
import { GlassPopupAnchor, GlassPopupSurface, defaultPopupContainer, useGlassPopup } from './glass-popup'

export type GlassSelectOption = { value: string; label: ReactNode; disabled?: boolean }

export type GlassSelectProps = {
  label: ReactNode
  options: GlassSelectOption[]
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  placeholder?: string
  disabled?: boolean
  name?: string
  /** `quick`: it opens in 250 ms and shuts in 200 (Emil Kowalski's timings for a list that opens), the same motion played faster. Default: the page's tempo (`setGlassTempo`), else `default`, the time it was made with. */
  tempo?: GlassTempo
  /** `stack`（默认）：上标签下控件；`row`：左标签右控件（适合紧凑设置行）。 */
  layout?: 'stack' | 'row'
  /** `md`（默认）：标准 48px 胶囊；`sm`：36px 紧凑胶囊。 */
  size?: 'sm' | 'md'
  /** `clear`（默认）：折射背景页面；`tinted`：使用实色填充玻璃（适用于 GlassDialog 内部，防止穿透采样底层场景）。 */
  material?: GlassMaterial
  triggerClassName?: string
  className?: string
}

export function GlassSelect({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  name,
  tempo,
  layout = 'stack',
  size = 'md',
  material = 'clear',
  triggerClassName = '',
  className = '',
}: GlassSelectProps) {
  const popup = useGlassPopup({ matchWidth: true, tempo })
  const controlled = value !== undefined ? { value } : {}
  const initial = defaultValue !== undefined ? { defaultValue } : {}
  const isRow = layout === 'row'
  const isSmall = size === 'sm'
  // Why: GlassDialog 标记了 data-glass-skip，弹窗内用 clear 触发器会穿透采样背后 3D 场景；
  // 启用 data-glass-fill 走 glass-popup 原生着色玻璃分支，保留完整液态拉丝与折射边缘而不穿透。
  const isTinted = material === 'tinted'

  const wrapperClass = isRow
    ? `flex w-full items-center justify-between gap-4 ${className}`
    : `flex w-64 flex-col gap-2 ${className}`
  const labelClass = isSmall
    ? 'min-w-0 text-[13px] font-medium text-neutral-900 select-none dark:text-white'
    : 'text-sm font-medium text-neutral-900 dark:text-white'
  const triggerSizeClass = isSmall
    ? `h-9 gap-2 pr-3 pl-3.5 text-[13px] ${isRow ? 'w-48 shrink-0' : 'w-full'}`
    : `h-12 gap-2 pr-4 pl-5 text-[15px] ${isRow ? 'w-56 shrink-0' : 'w-full'}`
  const triggerLookClass = isTinted
    ? 'border border-black/10 bg-white text-neutral-900 dark:border-white/15 dark:bg-neutral-800 dark:text-white'
    : 'border border-black/10 bg-white/60 text-neutral-900 dark:border-white/15 dark:bg-white/10 dark:text-white'
  const contentClass = isSmall
    ? 'z-[80] rounded-2xl p-1 text-[13px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
    : 'z-[80] rounded-3xl p-1.5 text-[15px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
  const itemClass = isSmall
    ? 'relative flex h-8 cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 font-medium outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-black/8 data-[selected]:font-semibold dark:data-[highlighted]:bg-white/12'
    : 'relative flex h-10 cursor-pointer items-center justify-between gap-2 rounded-2xl px-3.5 font-medium outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-black/8 data-[selected]:font-semibold dark:data-[highlighted]:bg-white/12'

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
      <div className={wrapperClass}>
        <SelectLabel className={labelClass}>{label}</SelectLabel>
        <SelectTrigger
          data-glass-host=""
          data-glass-fill={isTinted ? '' : undefined}
          className={`flex cursor-pointer items-center justify-between rounded-full font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900 ${triggerSizeClass} ${triggerLookClass} ${triggerClassName}`}
        >
          <GlassPopupAnchor popup={popup} />
          <SelectValue className="min-w-0 flex-1 truncate text-left" />
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`${isSmall ? 'size-3.5' : 'size-4'} shrink-0 opacity-60`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </SelectTrigger>
      </div>
      <SelectContent data-glass-popup="" data-glass-skip="" sideOffset={isSmall ? 8 : 12} align={isRow ? 'end' : 'start'} className={contentClass}>
        <GlassPopupSurface popup={popup} />
        <SelectList className={`${isSmall ? 'max-h-60 rounded-xl' : 'max-h-72 rounded-[18px]'} overflow-y-auto outline-none`}>
          {options.map((o, i) => (
            <SelectItem key={o.value} value={o.value} disabled={o.disabled} style={{ '--glass-i': i } as CSSProperties} className={itemClass}>
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              <SelectItemIndicator className="shrink-0 text-[#007aff]">
                <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
                  <path d="M5 12.5 9.5 17 19 7.5" />
                </svg>
              </SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  )
}

export default GlassSelect
