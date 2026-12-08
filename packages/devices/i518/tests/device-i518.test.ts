import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildPrimaryKeyBindings,
  DEFAULT_CODE_KEY_MAP,
  detectKeymapConflicts,
  expandVariantManifest,
  formatPhysicalKeyLabel,
  I518_KEYMAP_PRESETS,
  I518_REQUIRED_ANCHORS,
  I518_REQUIRED_KEY_IDS,
  I518_SEMANTIC_KEYS,
  ManifestValidationError,
  mapKeyboardEvent,
  resolveKeymap,
  validateI518Manifest,
} from '@/index';

const MANIFEST_PATH = path.resolve(import.meta.dirname, '../../../../vendor/blender/i518/manifest.json');

describe('@bbk-cappuccino/device-i518', () => {
  it('validates vendored blender manifest v1 and expands White/Black variants', () => {
    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const manifest = validateI518Manifest(raw);
    expect(manifest.device).toBe('bbk-i518');
    expect(manifest.screen.pixels).toEqual([240, 320]);
    expect(manifest.screen.uvFlipY).toBe(false);

    for (const variant of ['White', 'Black'] as const) {
      const expanded = expandVariantManifest(manifest, variant);
      expect(expanded.rootNode).toBe(`Root_BBK_i518_${variant}`);
      for (const k of I518_REQUIRED_KEY_IDS) {
        expect(expanded.keys[k].node).toContain(`i518_${variant}_`);
        expect(expanded.keys[k].baseNode).toContain(`i518_${variant}_`);
      }
      for (const a of I518_REQUIRED_ANCHORS) {
        expect(expanded.anchors[a]).toContain(`i518_${variant}_Anchor_`);
      }
    }
  });

  it('rejects malformed manifests', () => {
    expect(() => validateI518Manifest({ manifestVersion: 2 })).toThrow(ManifestValidationError);
  });

  it('covers all 21 MT6235B semantic keys and filters OS modifiers', () => {
    const covered = new Set(Object.values(DEFAULT_CODE_KEY_MAP));
    for (const key of I518_SEMANTIC_KEYS) {
      expect(covered.has(key)).toBe(true);
    }
    expect(mapKeyboardEvent({ code: 'Digit8', shiftKey: true, key: '*' })).toBe('STAR');
    expect(mapKeyboardEvent({ code: 'Digit3', shiftKey: true, key: '#' })).toBe('HASH');
    expect(mapKeyboardEvent({ code: 'KeyQ', ctrlKey: true })).toBeNull();
    expect(mapKeyboardEvent({ code: 'F4', altKey: true })).toBeNull();
    expect(mapKeyboardEvent({ code: 'KeyQ', metaKey: true })).toBeNull();
  });

  it('resolves multi-keymap presets, detects conflicts, and formats physical key labels', () => {
    expect(I518_KEYMAP_PRESETS.length).toBe(3);

    const wasd = resolveKeymap('wasd', { KeyH: 'OK' });
    expect(wasd.KeyW).toBe('UP');
    expect(wasd.KeyH).toBe('OK');

    const conflictReport = detectKeymapConflicts(wasd, { Enter: 'UP' });
    expect(conflictReport.duplicateCodes.some((d) => d.code === 'Enter')).toBe(true);
    expect(conflictReport.unboundSemanticKeys).toEqual([]);

    const bindings = buildPrimaryKeyBindings(wasd);
    expect(bindings.UP).toContain('KeyW');
    expect(formatPhysicalKeyLabel('KeyQ')).toBe('Q');
    expect(formatPhysicalKeyLabel('ArrowUp')).toBe('↑');
    expect(formatPhysicalKeyLabel('Numpad5')).toBe('Num5');
  });
});
