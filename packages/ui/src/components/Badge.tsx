import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'accent';

export interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
}

/** 运行态与里程碑语义徽章 */
export function Badge({ tone = 'neutral', dot = false, children }: BadgeProps) {
  const toneClass = tone === 'neutral' ? '' : `bbk-badge--${tone}`;
  return (
    <span className={`bbk-badge ${toneClass}`}>
      {dot && <span className="bbk-dot" />}
      {children}
    </span>
  );
}
