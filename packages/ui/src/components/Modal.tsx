import { type ReactNode, useEffect } from 'react';
import { Button } from '@/components/Button';

export interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose?: () => void;
  closeLabel?: string;
  closable?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

/** 通用毛玻璃弹窗容器，支持 Escape 关闭及可选阻断式引导 */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  closeLabel = '✕',
  closable = true,
  footer,
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open || !closable || !onClose) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, closable, onClose]);

  if (!open) return null;

  return (
    <div
      className="bbk-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(ev) => {
        if (closable && onClose && ev.target === ev.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bbk-modal">
        <div className="bbk-modal-header">
          <div>
            <h2 className="bbk-modal-title">{title}</h2>
            {subtitle && <p className="bbk-modal-subtitle">{subtitle}</p>}
          </div>
          {closable && onClose && (
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
              {closeLabel}
            </Button>
          )}
        </div>
        <div className="bbk-modal-body">{children}</div>
        {footer && <div className="bbk-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
