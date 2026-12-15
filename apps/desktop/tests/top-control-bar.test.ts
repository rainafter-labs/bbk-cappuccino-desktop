import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GlassButtonGroup, GlassButtonGroupItem } from '@bbk-cappuccino/ui';
import { TopControlBar } from '@/components/TopControlBar';

const GLASS_BUTTON_GROUP_MARKER = Symbol.for('liquid-glass.GlassButtonGroup');

function extractTagsByRole(html: string, role: string): string[] {
  const re = new RegExp(`<[^>]*role="${role}"[^>]*>`, 'g');
  return html.match(re) ?? [];
}

describe('TopControlBar & GlassButtonGroup nested container isolation', () => {
  it('renders outer container GlassButtonGroup without tinted glass host even when children are wrapped', () => {
    function MenuLikeWrapper({ children }: { children: ReactNode }) {
      return createElement('div', null, children);
    }

    const html = renderToStaticMarkup(
      createElement(
        GlassButtonGroup,
        { container: true, 'aria-label': 'wrapped-bar' },
        createElement(
          MenuLikeWrapper,
          null,
          createElement(GlassButtonGroup, { material: 'clear' }, createElement(GlassButtonGroupItem, null, '1x')),
        ),
        createElement(
          MenuLikeWrapper,
          null,
          createElement(GlassButtonGroup, { material: 'clear' }, createElement(GlassButtonGroupItem, null, 'View')),
        ),
      ),
    );

    const toolbars = extractTagsByRole(html, 'toolbar');
    expect(toolbars).toHaveLength(1);
    expect(toolbars[0]).toContain('gap-2');
    expect(toolbars[0]).not.toContain('data-glass-host');
    expect(toolbars[0]).not.toContain('bg-white');
  });

  it('recognizes nested GlassButtonGroup across HMR proxy function identities via Symbol marker', () => {
    function SimulatedHmrProxyGroup({ children }: { children?: ReactNode }) {
      return createElement('div', { 'data-proxy-child': '' }, children);
    }
    Object.defineProperty(SimulatedHmrProxyGroup, GLASS_BUTTON_GROUP_MARKER, { value: true });

    const html = renderToStaticMarkup(
      createElement(
        GlassButtonGroup,
        { 'aria-label': 'hmr-bar' },
        createElement(SimulatedHmrProxyGroup, null, 'A'),
        createElement(SimulatedHmrProxyGroup, null, 'B'),
      ),
    );

    const toolbars = extractTagsByRole(html, 'toolbar');
    expect(toolbars).toHaveLength(1);
    expect(toolbars[0]).toContain('gap-2');
    expect(toolbars[0]).not.toContain('data-glass-host');
    expect(toolbars[0]).not.toContain('bg-white');
  });

  it('keeps TopControlBar outer toolbar clusters free of tinted glass backdrops', () => {
    const html = renderToStaticMarkup(
      createElement(TopControlBar, {
        onPowerOrBoot: () => {},
        onRunControl: () => {},
        onSetSpeed: () => {},
        onScreenshot: () => {},
      }),
    );

    const toolbars = extractTagsByRole(html, 'toolbar');
    expect(toolbars).toHaveLength(2);
    for (const tag of toolbars) {
      expect(tag).toContain('gap-2');
      expect(tag).not.toContain('data-glass-host');
      expect(tag).not.toContain('bg-white');
    }
  });
});
