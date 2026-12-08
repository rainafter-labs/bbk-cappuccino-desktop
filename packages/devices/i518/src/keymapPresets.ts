import { DEFAULT_CODE_KEY_MAP, I518_SEMANTIC_KEYS, type I518SemanticKey } from '@/keymap';

/** 键位预设方案标识符 */
export type KeymapPresetId = 'default' | 'numpad' | 'wasd' | 'custom';

/** 右手数字小键盘优先方案（方向控制保留方向键与 WASD 兼顾，软键/数字区集中右侧） */
export const NUMPAD_CODE_KEY_MAP: Readonly<Record<string, I518SemanticKey>> = {
  ...DEFAULT_CODE_KEY_MAP,
  NumpadDecimal: 'STAR',
  NumpadDivide: 'STAR',
  NumpadSubtract: 'HASH',
  NumpadAdd: 'HASH',
  Numpad0: '0',
  Numpad1: '1',
  Numpad2: '2',
  Numpad3: '3',
  Numpad4: '4',
  Numpad5: '5',
  Numpad6: '6',
  Numpad7: '7',
  Numpad8: '8',
  Numpad9: '9',
  NumpadEnter: 'OK',
  KeyZ: 'LSK',
  KeyX: 'RSK',
};

/** WASD 单手左手导航 + 右手输入方案 */
export const WASD_CODE_KEY_MAP: Readonly<Record<string, I518SemanticKey>> = {
  ...DEFAULT_CODE_KEY_MAP,
  KeyW: 'UP',
  KeyS: 'DOWN',
  KeyA: 'LEFT',
  KeyD: 'RIGHT',
  KeyJ: 'OK',
  KeyU: 'LSK',
  KeyI: 'RSK',
  KeyK: 'SEND',
  KeyL: 'POWER',
};

export interface KeymapPresetMeta {
  id: Exclude<KeymapPresetId, 'custom'>;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  map: Readonly<Record<string, I518SemanticKey>>;
}

export const I518_KEYMAP_PRESETS: ReadonlyArray<KeymapPresetMeta> = [
  {
    id: 'default',
    labelZh: '标准 PC（默认）',
    labelEn: 'Standard PC',
    descZh: '方向键导航 · Enter/Space 确认 · Q/E 软键 · 主/小键盘数字输入',
    descEn: 'Arrows + Enter/Space + Q/E softkeys + number rows/numpad',
    map: DEFAULT_CODE_KEY_MAP,
  },
  {
    id: 'numpad',
    labelZh: '小键盘优先',
    labelEn: 'Numpad Focus',
    descZh: '强化右侧数字小键盘输入与 Numpad */# · Z/X 软键',
    descEn: 'Numpad digits + Numpad */# + Z/X softkeys',
    map: NUMPAD_CODE_KEY_MAP,
  },
  {
    id: 'wasd',
    labelZh: 'WASD 游戏手位',
    labelEn: 'WASD Layout',
    descZh: 'WASD 方向 + J 确认 · U/I 软键 · K/L 拨号挂机',
    descEn: 'WASD D-pad + J OK + U/I softkeys + K/L Call & End',
    map: WASD_CODE_KEY_MAP,
  },
];

/** 冲突或缺失覆盖诊断结果 */
export interface KeymapConflictReport {
  /** 同一个物理键被多条自定义规则覆写导致的冲突列表 */
  duplicateCodes: Array<{ code: string; keys: I518SemanticKey[] }>;
  /** 在最终有效映射中未获得任何物理键绑定的语义按键 */
  unboundSemanticKeys: I518SemanticKey[];
}

/**
 * 合并预设方案与用户自定义覆盖键位（customKeymap 中的值可为标准 `I518SemanticKey`）。
 * // Why: 用户在编辑单个按键（如 `Space -> OK` 或 `KeyW -> UP`）时，仅覆盖目标物理键码而不破坏其余默认按键可用性。
 */
export function resolveKeymap(
  preset: KeymapPresetId,
  customKeymap?: Readonly<Record<string, string>>,
): Record<string, I518SemanticKey> {
  const base = preset === 'numpad' ? NUMPAD_CODE_KEY_MAP : preset === 'wasd' ? WASD_CODE_KEY_MAP : DEFAULT_CODE_KEY_MAP;
  const resolved: Record<string, I518SemanticKey> = { ...base };
  if (customKeymap) {
    const validSet = new Set<string>(I518_SEMANTIC_KEYS);
    for (const [code, semantic] of Object.entries(customKeymap)) {
      if (code.trim() && validSet.has(semantic)) {
        resolved[code.trim()] = semantic as I518SemanticKey;
      }
    }
  }
  return resolved;
}

/**
 * 为 UI 键位编辑器计算每个语义按键当前分配的主物理键码及冲突告警。
 */
export function buildPrimaryKeyBindings(
  codeToSemantic: Readonly<Record<string, I518SemanticKey>>,
): Record<I518SemanticKey, string[]> {
  const result = {} as Record<I518SemanticKey, string[]>;
  for (const k of I518_SEMANTIC_KEYS) {
    result[k] = [];
  }
  for (const [code, semantic] of Object.entries(codeToSemantic)) {
    result[semantic].push(code);
  }
  return result;
}

/**
 * 检测自定义映射或覆盖表中的物理键冲突与缺失语义按键。
 * // Why: 当用户将已被占用物理键（如 `Enter`）重新绑定到另一功能，或覆盖后导致某个必要按键失去全部物理键时，必须立即给出可操作警示。
 */
export function detectKeymapConflicts(
  effectiveMap: Readonly<Record<string, I518SemanticKey>>,
  customOverrides?: Readonly<Record<string, string>>,
): KeymapConflictReport {
  const codeClaims = new Map<string, Set<I518SemanticKey>>();
  if (customOverrides) {
    const validSet = new Set<string>(I518_SEMANTIC_KEYS);
    for (const [code, semantic] of Object.entries(customOverrides)) {
      if (!validSet.has(semantic)) continue;
      // 若自定义条目试图覆盖内置默认映射中已归属另一语义键的物理键，记录为重绑定冲突提示
      const prevDefault = DEFAULT_CODE_KEY_MAP[code];
      const set = codeClaims.get(code) ?? new Set<I518SemanticKey>();
      if (prevDefault && prevDefault !== semantic) {
        set.add(prevDefault);
      }
      set.add(semantic as I518SemanticKey);
      codeClaims.set(code, set);
    }
  }

  const duplicateCodes: Array<{ code: string; keys: I518SemanticKey[] }> = [];
  for (const [code, set] of codeClaims) {
    if (set.size > 1) {
      duplicateCodes.push({ code, keys: Array.from(set) });
    }
  }

  const covered = new Set<I518SemanticKey>(Object.values(effectiveMap));
  const unboundSemanticKeys = I518_SEMANTIC_KEYS.filter((k) => !covered.has(k));

  return { duplicateCodes, unboundSemanticKeys };
}

/** 将 `KeyboardEvent.code` 格式化为紧凑易读的键帽缩写（如 `KeyQ -> Q`, `Digit1 -> 1`, `ArrowUp -> ↑`） */
export function formatPhysicalKeyLabel(code: string): string {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  switch (code) {
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Backspace':
      return 'Bksp';
    case 'Escape':
      return 'Esc';
    case 'Minus':
      return '-';
    case 'Equal':
      return '=';
    case 'Slash':
      return '/';
    default:
      return code;
  }
}
