import { useId, type ReactNode } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/upstream/liquid-glass/glass-dialog';
import type { GlassOptics } from '@/upstream/liquid-glass/glass-layer';

export const panelOptics: GlassOptics = {
  tintColor: '#f3f7fa',
  borderColor: '#fff',
  borderAlpha: 0.72,
  borderWidth: 1,
  bendMode: 'bezel',
  bendDepth: 0.11,
  refraction: 1.4,
  dispersion: 0.07,
  rimShine: 0.62,
  frostMix: 0.88,
  cursorLight: false,
  dark: { tint: 0.68, tintColor: '#f3f7fa' },
};

interface SurfaceDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel: string;
  closable?: boolean;
  footer?: ReactNode;
  children: ReactNode;
  returnFocus?: () => HTMLElement | null;
}

export function SurfaceDialog({
  open,
  title,
  subtitle,
  onClose,
  closeLabel,
  closable = true,
  footer,
  children,
  returnFocus,
}: SurfaceDialogProps) {
  const headingId = useId();
  return (
    <GlassDialog
      open={open}
      dismissible={closable}
      onOpenChange={(next) => {
        if (!next && closable) onClose();
      }}
    >
      <GlassDialogContent
        inline
        className="glass-work-panel rounded-[28px]"
        dim={0}
        tint={0.38}
        blur={15}
        optics={panelOptics}
        initialFocus={() => document.getElementById(headingId)}
        finalFocus={returnFocus}
      >
        <div className="glass-panel-body">
          <div className="glass-panel-head">
            <div>
              <GlassDialogTitle id={headingId} tabIndex={-1}>
                {title}
              </GlassDialogTitle>
              {subtitle && <GlassDialogDescription className="mt-1!">{subtitle}</GlassDialogDescription>}
            </div>
            {closable && (
              <GlassDialogClose className="glass-panel-close" aria-label={closeLabel}>
                ×
              </GlassDialogClose>
            )}
          </div>
          <div className="glass-panel-scroll">{children}</div>
          {footer && <GlassDialogFooter className="glass-panel-footer">{footer}</GlassDialogFooter>}
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
}
