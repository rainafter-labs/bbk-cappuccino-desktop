/**
 * 与 `mtk6235.mmio.keypad.KEY_INDEX` 和 `mtk6235.ui.sdl_window.PC_KEY_MAP` 对齐的权威语义按键列表。
 */
export const I518_SEMANTIC_KEYS = [
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'OK',
  'LSK',
  'RSK',
  'SEND',
  'POWER',
  '0',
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
  'HASH',
] as const;

export type I518SemanticKey = (typeof I518_SEMANTIC_KEYS)[number];

/**
 * 默认 `KeyboardEvent.code` -> MT6235B 语义键映射表（等价于 `mtk6235/ui/sdl_window.py` 中的 `PC_KEY_MAP`）。
 * // Why: 基于物理键码 `KeyboardEvent.code` 进行主映射，确保切入中文输入法或非美式键盘布局时按键仍保持固定物理位置对应。
 */
export const DEFAULT_CODE_KEY_MAP: Readonly<Record<string, I518SemanticKey>> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  Enter: 'OK',
  Space: 'OK',
  NumpadEnter: 'OK',
  KeyQ: 'LSK',
  F1: 'LSK',
  KeyE: 'RSK',
  F2: 'RSK',
  Backspace: 'RSK',
  Digit0: '0',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
  Digit7: '7',
  Digit8: '8',
  Digit9: '9',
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
  NumpadMultiply: 'STAR',
  Minus: 'STAR',
  Equal: 'HASH',
  Slash: 'HASH',
  KeyC: 'SEND',
  F3: 'SEND',
  Escape: 'POWER',
  F4: 'POWER',
};

export interface KeyboardEventLike {
  code: string;
  key?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

/**
 * 将 DOM KeyboardEvent 转换为 MT6235B 语义键名称。
 * // Why: 当按住系统修饰键（Ctrl/Alt/Meta）时直接返回 `null`，避免截获浏览器/系统快捷键；对 `*` 与 `#` 额外兜底匹配，兼容不同区位按键习惯。
 */
export function mapKeyboardEvent(
  ev: KeyboardEventLike,
  codeMap: Readonly<Record<string, I518SemanticKey>> = DEFAULT_CODE_KEY_MAP,
): I518SemanticKey | null {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) {
    return null;
  }
  if (ev.key === '*' || (ev.shiftKey && ev.code === 'Digit8')) {
    return 'STAR';
  }
  if (ev.key === '#' || (ev.shiftKey && ev.code === 'Digit3')) {
    return 'HASH';
  }
  return codeMap[ev.code] ?? null;
}

export const I518_KEY_LABELS: Readonly<Record<I518SemanticKey, { zh: string; en: string; hint: string }>> = {
  UP: { zh: '上', en: 'Up', hint: '↑' },
  DOWN: { zh: '下', en: 'Down', hint: '↓' },
  LEFT: { zh: '左', en: 'Left', hint: '←' },
  RIGHT: { zh: '右', en: 'Right', hint: '→' },
  OK: { zh: '确认', en: 'OK', hint: 'Enter/Space' },
  LSK: { zh: '左软键', en: 'LSK', hint: 'Q / F1' },
  RSK: { zh: '右软键', en: 'RSK', hint: 'E / F2 / Bksp' },
  SEND: { zh: '拨号', en: 'Call', hint: 'C / F3' },
  POWER: { zh: '挂机/电源', en: 'End/Power', hint: 'Esc / F4' },
  '0': { zh: '0', en: '0', hint: '0' },
  '1': { zh: '1', en: '1', hint: '1' },
  '2': { zh: '2', en: '2', hint: '2' },
  '3': { zh: '3', en: '3', hint: '3' },
  '4': { zh: '4', en: '4', hint: '4' },
  '5': { zh: '5', en: '5', hint: '5' },
  '6': { zh: '6', en: '6', hint: '6' },
  '7': { zh: '7', en: '7', hint: '7' },
  '8': { zh: '8', en: '8', hint: '8' },
  '9': { zh: '9', en: '9', hint: '9' },
  STAR: { zh: '*', en: '*', hint: '* / -' },
  HASH: { zh: '#', en: '#', hint: '# / = / /' },
};

/** 手机在不同场景状态下的世界空间中心位姿（米制，中心位于机身几何中心） */
export const I518_PHONE_POSES = {
  desk: {
    position: [0.0, 0.0098, 0.06] as [number, number, number],
    rotation: [-Math.PI / 2, 0.0, 0.06] as [number, number, number],
  },
  held: {
    position: [0.0, 0.145, 0.14] as [number, number, number],
    rotation: [-0.14, 0.0, 0.0] as [number, number, number],
  },
  panel: {
    position: [0.015, 0.072, 0.01] as [number, number, number],
    rotation: [-0.42, 0.28, 0.0] as [number, number, number],
  },
} as const;

export const I518_CAMERA_PRESETS = {
  desk: {
    position: [0.02, 0.46, 0.8] as [number, number, number],
    target: [0.02, 0.12, -0.04] as [number, number, number],
    fov: 42,
  },
  panel: {
    position: [0.13, 0.19, 0.35] as [number, number, number],
    target: [0.15, 0.095, -0.08] as [number, number, number],
    fov: 40,
  },
  use: {
    position: [0.0, 0.184, 0.398] as [number, number, number],
    target: [0.0, 0.146, 0.14] as [number, number, number],
    fov: 34,
  },
  inspect: {
    position: [0.095, 0.193, 0.305] as [number, number, number],
    target: [0.0, 0.145, 0.14] as [number, number, number],
    fov: 36,
  },
  front: {
    position: [0.0, 0.184, 0.398] as [number, number, number],
    target: [0.0, 0.146, 0.14] as [number, number, number],
    fov: 34,
  },
  back: {
    position: [0.0, 0.151, -0.1] as [number, number, number],
    target: [0.0, 0.145, 0.14] as [number, number, number],
    fov: 35,
  },
  side: {
    position: [0.21, 0.163, 0.225] as [number, number, number],
    target: [0.0, 0.145, 0.14] as [number, number, number],
    fov: 35,
  },
  bottom: {
    position: [0.035, -0.025, 0.235] as [number, number, number],
    target: [0.0, 0.125, 0.14] as [number, number, number],
    fov: 35,
  },
} as const;

export type I518CameraPresetName = keyof typeof I518_CAMERA_PRESETS;
export type I518InspectPreset = 'inspect' | 'front' | 'back' | 'side' | 'bottom';
