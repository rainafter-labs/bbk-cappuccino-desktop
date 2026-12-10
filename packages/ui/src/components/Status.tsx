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
    <span className="glass-status" data-tone={tone}>
      {dot && <i aria-hidden="true" />}
      {children}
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
    <div className="glass-notice" data-tone={tone} role={tone === 'danger' ? 'alert' : undefined}>
      {title && <strong>{title}</strong>}
      <div>{children}</div>
      {actions && <div className="glass-notice-actions">{actions}</div>}
    </div>
  );
}
