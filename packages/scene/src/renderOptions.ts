import type { QualityTier } from '@/materials/i518Materials';

/** 渲染超采样倍率选项 */
export type SupersampleOption = 'auto' | '1x' | '1.25x' | '1.5x';

/** 可独立开关的 3D 渲染与后处理画质选项 */
export interface RenderOptions {
  /** 是否启用 `HalfFloatType` 16-bit 线性 HDR 离屏缓冲 */
  hdrOffscreen: boolean;
  /** 是否启用 4× MSAA 离屏多重采样抗锯齿 */
  msaa: boolean;
  /** 是否启用毫米级微缝接触阴影（`GTAOPass`） */
  gtao: boolean;
  /** 是否启用线性空间 `SMAAPass` 形态学抗锯齿 */
  smaa: boolean;
  /** 是否启用 `OutputPass` / `AgX - Medium High Contrast` 色调映射 */
  agxOutput: boolean;
  /** 是否启用高阈值选择性 `UnrealBloomPass` 辉光（增强键盘灯通透感） */
  bloom: boolean;
  /** 渲染 DPR / 超采样倍率 */
  supersample: SupersampleOption;
}

/** 按预设画质档位返回推荐的独立画质选项组合 */
export function getDefaultRenderOptions(quality: QualityTier): RenderOptions {
  if (quality === 'low') {
    return {
      hdrOffscreen: false,
      msaa: false,
      gtao: false,
      smaa: false,
      agxOutput: true,
      bloom: false,
      supersample: '1x',
    };
  }
  if (quality === 'ultra') {
    return {
      hdrOffscreen: true,
      msaa: true,
      gtao: true,
      // Why: 启用 4× MSAA 后 SMAA 形态学抗锯齿收益极微却增加 3 个全屏 Pass，默认关闭并保留独立开关供按需开启。
      smaa: false,
      agxOutput: true,
      bloom: true,
      supersample: '1.5x',
    };
  }
  return {
    hdrOffscreen: true,
    msaa: true,
    gtao: true,
    smaa: false,
    agxOutput: true,
    bloom: true,
    supersample: '1.25x',
  };
}

/** 比较两组独立渲染选项是否完全一致 */
export function areRenderOptionsEqual(a: RenderOptions, b: RenderOptions): boolean {
  return (
    a.hdrOffscreen === b.hdrOffscreen &&
    a.msaa === b.msaa &&
    a.gtao === b.gtao &&
    a.smaa === b.smaa &&
    a.agxOutput === b.agxOutput &&
    a.bloom === b.bloom &&
    a.supersample === b.supersample
  );
}

/** 判断是否需要挂载离屏 `EffectComposer` 后处理管线 */
export function hasOffscreenPostPipeline(
  options: Pick<RenderOptions, 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'bloom'>,
): boolean {
  return options.hdrOffscreen || options.msaa || options.gtao || options.smaa || options.bloom;
}

/** 结合显示器原生 DPR 与超采样配置，计算实际生效的渲染像素比（上限 2×） */
export function resolveEffectiveDpr(quality: QualityTier, supersample: SupersampleOption, nativeDpr: number): number {
  const safeNative = Number.isFinite(nativeDpr) && nativeDpr > 0 ? nativeDpr : 1;
  const effectiveTier: SupersampleOption =
    supersample === 'auto' ? (quality === 'ultra' ? '1.5x' : quality === 'high' ? '1.25x' : '1x') : supersample;

  if (effectiveTier === '1x') {
    return 1;
  }
  if (effectiveTier === '1.5x') {
    return Math.min(2, Math.max(1.5, safeNative));
  }
  return Math.min(2, Math.max(1.25, safeNative));
}
