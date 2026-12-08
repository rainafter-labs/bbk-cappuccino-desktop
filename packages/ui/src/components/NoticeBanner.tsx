import type { ReactNode } from 'react';

export type NoticeTone = 'info' | 'warn' | 'danger' | 'ok';

export interface NoticeBannerProps {
  tone?: NoticeTone;
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** 提示/告警/合规横幅组件 */
export function NoticeBanner({ tone = 'info', title, actions, children }: NoticeBannerProps) {
  return (
    <div className={`bbk-banner bbk-banner--${tone}`}>
      {title && <strong>{title}</strong>}
      <div>{children}</div>
      {actions && <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>{actions}</div>}
    </div>
  );
}
