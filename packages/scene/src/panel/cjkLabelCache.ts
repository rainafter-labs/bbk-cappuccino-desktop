import * as THREE from 'three';

export interface CachedLabelEntry {
  texture: THREE.CanvasTexture;
  logicalWidth: number;
  logicalHeight: number;
}

interface LabelCacheOptions {
  text: string;
  fontSize?: number;
  color?: string;
  fontWeight?: 'normal' | 'medium' | 'bold';
  maxWidth?: number;
}

const MAX_CACHE_ENTRIES = 160;
const cache = new Map<string, CachedLabelEntry>();
let measureCtx: CanvasRenderingContext2D | null = null;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!measureCtx) {
    const c = document.createElement('canvas');
    measureCtx = c.getContext('2d');
  }
  return measureCtx;
}

/**
 * 为 `@react-three/uikit` `<Image>` 生成并 LRU 缓存 HiDPI 中文/混合文本透明贴图。
 * // Why: `@pmndrs/msdfonts` 默认字体不含 CJK 汉字字形，统一通过 2.5× 超采样 CanvasTexture 渲染高清抗锯齿中文与符号。
 */
export function getCjkLabelTexture({
  text,
  fontSize = 14,
  color = '#eef4ff',
  fontWeight = 'medium',
  maxWidth,
}: LabelCacheOptions): CachedLabelEntry | null {
  const safeText = text || ' ';
  const cacheKey = `${safeText}|${fontSize}|${color}|${fontWeight}|${maxWidth ?? 'auto'}`;
  const existing = cache.get(cacheKey);
  if (existing) {
    cache.delete(cacheKey);
    cache.set(cacheKey, existing);
    return existing;
  }

  const mCtx = getMeasureContext();
  if (!mCtx) return null;

  const weightCss = fontWeight === 'bold' ? '700' : fontWeight === 'medium' ? '600' : '400';
  const fontCss = `${weightCss} ${fontSize}px "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
  mCtx.font = fontCss;
  const rawMeasured = Math.ceil(mCtx.measureText(safeText).width) + 4;
  const logicalWidth = Math.max(8, maxWidth ? Math.min(rawMeasured, maxWidth) : rawMeasured);
  const logicalHeight = Math.max(12, Math.ceil(fontSize * 1.38));

  const scale = 2.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(8, Math.ceil(logicalWidth * scale));
  canvas.height = Math.max(8, Math.ceil(logicalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);
  ctx.font = fontCss;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(safeText, 1, logicalHeight * 0.52, logicalWidth - 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = cache.get(oldestKey);
      oldest?.texture.dispose();
      cache.delete(oldestKey);
    }
  }

  const entry: CachedLabelEntry = { texture, logicalWidth, logicalHeight };
  cache.set(cacheKey, entry);
  return entry;
}

/** 清理全部 3D 立牌文字贴图缓存（供卸载或测试收尾调用） */
export function disposeCjkLabelCache(): void {
  for (const item of cache.values()) {
    item.texture.dispose();
  }
  cache.clear();
}
