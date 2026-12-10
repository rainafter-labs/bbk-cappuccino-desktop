import type { ReactNode } from 'react';

export type StatusTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'accent';

export function StatusText({
  tone = 'neutral',
  dot,
  children,
}: {
  tone?: StatusTone;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="lg-status" data-tone={tone}>
      {dot && <i aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export function StatusNotice({
  tone = 'info',
  title,
  actions,
  children,
}: {
  tone?: 'info' | 'warn' | 'danger' | 'ok';
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="lg-notice" data-tone={tone} role={tone === 'danger' ? 'alert' : undefined}>
      {title && <strong className="lg-notice-title">{title}</strong>}
      <div className="lg-notice-body">{children}</div>
      {actions && <div className="lg-notice-actions">{actions}</div>}
    </div>
  );
}
