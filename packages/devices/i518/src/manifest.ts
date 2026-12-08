export type I518Variant = 'White' | 'Black';

export type I518KeyId =
  | 'OK'
  | 'DPAD'
  | 'SOFTKEY_L'
  | 'SOFTKEY_R'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'STAR'
  | '0'
  | 'HASH';

export const I518_REQUIRED_KEY_IDS: readonly I518KeyId[] = [
  'OK',
  'DPAD',
  'SOFTKEY_L',
  'SOFTKEY_R',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'STAR',
  '0',
  'HASH',
] as const;

export type I518AnchorId = 'usb' | 'jack' | 'speaker' | 'earpiece' | 'camera';

export const I518_REQUIRED_ANCHORS: readonly I518AnchorId[] = ['usb', 'jack', 'speaker', 'earpiece', 'camera'] as const;

export interface I518KeyEntry {
  node: string;
  baseNode: string;
  mode?: 'angular' | 'rocker_v';
  map?: string[];
}

export interface I518TextureEntry {
  name: string;
  mimeType: string;
  size: [number, number];
  bytes: number;
}

export interface I518ManifestV1 {
  manifestVersion: 1;
  device: 'bbk-i518';
  assetVersion: string;
  sourceCommit: string;
  blendSha256: string;
  coordinateSystem: {
    units: string;
    up: string;
    front: string;
    anchorOutwardAxis: string;
    scale: number;
  };
  variants: Record<I518Variant, string>;
  keys: Record<I518KeyId, I518KeyEntry>;
  screen: {
    node: string;
    material: string;
    pixels: [number, number];
    uvFlipY: boolean;
  };
  anchors: Record<I518AnchorId, string>;
  textures: I518TextureEntry[];
}

export class ManifestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManifestValidationError';
  }
}

function assertNonEmptyString(val: unknown, label: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new ManifestValidationError(`Manifest field ${label} must be a non-empty string`);
  }
  return val;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

/**
 * 按契约 #3 严格校验从 Blender 上游导出的 `manifest.json`（含双变体节点、16 组按键、240x320 屏幕及 5 组外设锚点）。
 */
export function validateI518Manifest(raw: unknown): I518ManifestV1 {
  if (!isRecord(raw)) {
    throw new ManifestValidationError('Manifest root must be a JSON object');
  }
  if (raw.manifestVersion !== 1) {
    throw new ManifestValidationError(`Unsupported manifestVersion: ${String(raw.manifestVersion)}`);
  }
  if (raw.device !== 'bbk-i518') {
    throw new ManifestValidationError(`Unexpected device id: ${String(raw.device)}`);
  }
  assertNonEmptyString(raw.assetVersion, 'assetVersion');
  assertNonEmptyString(raw.sourceCommit, 'sourceCommit');
  assertNonEmptyString(raw.blendSha256, 'blendSha256');

  if (!isRecord(raw.variants)) {
    throw new ManifestValidationError('Manifest missing variants object');
  }
  assertNonEmptyString(raw.variants.White, 'variants.White');
  assertNonEmptyString(raw.variants.Black, 'variants.Black');

  if (!isRecord(raw.keys)) {
    throw new ManifestValidationError('Manifest missing keys object');
  }
  for (const keyId of I518_REQUIRED_KEY_IDS) {
    const entry = raw.keys[keyId];
    if (!isRecord(entry)) {
      throw new ManifestValidationError(`Manifest missing key entry: keys.${keyId}`);
    }
    assertNonEmptyString(entry.node, `keys.${keyId}.node`);
    assertNonEmptyString(entry.baseNode, `keys.${keyId}.baseNode`);
    if (keyId === 'DPAD') {
      if (entry.mode !== 'angular' || !Array.isArray(entry.map) || entry.map.length !== 4) {
        throw new ManifestValidationError("keys.DPAD must define mode='angular' and 4-item map");
      }
    }
    if (keyId === 'SOFTKEY_L' || keyId === 'SOFTKEY_R') {
      if (entry.mode !== 'rocker_v' || !Array.isArray(entry.map) || entry.map.length !== 2) {
        throw new ManifestValidationError(`keys.${keyId} must define mode='rocker_v' and 2-item map`);
      }
    }
  }

  if (!isRecord(raw.screen)) {
    throw new ManifestValidationError('Manifest missing screen object');
  }
  assertNonEmptyString(raw.screen.node, 'screen.node');
  assertNonEmptyString(raw.screen.material, 'screen.material');
  if (!Array.isArray(raw.screen.pixels) || raw.screen.pixels[0] !== 240 || raw.screen.pixels[1] !== 320) {
    throw new ManifestValidationError('screen.pixels must be [240, 320]');
  }
  if (typeof raw.screen.uvFlipY !== 'boolean') {
    throw new ManifestValidationError('screen.uvFlipY must be boolean');
  }

  if (!isRecord(raw.anchors)) {
    throw new ManifestValidationError('Manifest missing anchors object');
  }
  for (const anchorId of I518_REQUIRED_ANCHORS) {
    assertNonEmptyString(raw.anchors[anchorId], `anchors.${anchorId}`);
  }

  if (!Array.isArray(raw.textures)) {
    throw new ManifestValidationError('Manifest missing textures array');
  }

  return raw as unknown as I518ManifestV1;
}

/** 将 `{v}` 占位节点模板展开为具体机身配色的实际节点/材质名 */
export function resolveVariantNode(template: string, variant: I518Variant): string {
  return template.replaceAll('{v}', variant);
}

export interface ExpandedVariantManifest {
  variant: I518Variant;
  rootNode: string;
  keys: Record<
    I518KeyId,
    {
      node: string;
      baseNode: string;
      mode?: 'angular' | 'rocker_v';
      map?: string[];
    }
  >;
  screen: {
    node: string;
    material: string;
    pixels: [number, number];
    uvFlipY: boolean;
  };
  anchors: Record<I518AnchorId, string>;
}

export function expandVariantManifest(manifest: I518ManifestV1, variant: I518Variant): ExpandedVariantManifest {
  const keys = {} as ExpandedVariantManifest['keys'];
  for (const keyId of I518_REQUIRED_KEY_IDS) {
    const k = manifest.keys[keyId];
    keys[keyId] = {
      node: resolveVariantNode(k.node, variant),
      baseNode: resolveVariantNode(k.baseNode, variant),
      ...(k.mode ? { mode: k.mode } : {}),
      ...(k.map ? { map: [...k.map] } : {}),
    };
  }
  const anchors = {} as Record<I518AnchorId, string>;
  for (const anchorId of I518_REQUIRED_ANCHORS) {
    anchors[anchorId] = resolveVariantNode(manifest.anchors[anchorId], variant);
  }
  return {
    variant,
    rootNode: manifest.variants[variant],
    keys,
    screen: {
      node: resolveVariantNode(manifest.screen.node, variant),
      material: resolveVariantNode(manifest.screen.material, variant),
      pixels: [...manifest.screen.pixels] as [number, number],
      uvFlipY: manifest.screen.uvFlipY,
    },
    anchors,
  };
}
