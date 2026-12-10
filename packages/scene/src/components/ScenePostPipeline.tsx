import { SceneRenderPipeline, type SceneRenderPipelineProps } from '@/pipeline/SceneRenderPipeline';
import type { RenderOptions } from '@/renderOptions';

export type ScenePostPipelineProps = Pick<RenderOptions, 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'bloom'> &
  Partial<Pick<SceneRenderPipelineProps, 'quality' | 'agxOutput' | 'benchmarkSpin' | 'vibrator'>>;

/**
 * 兼容旧版导出入口，内部委托给统一的高性能 `SceneRenderPipeline`。
 */
export function ScenePostPipeline({ quality = 'high', agxOutput = true, ...rest }: ScenePostPipelineProps) {
  return <SceneRenderPipeline quality={quality} agxOutput={agxOutput} {...rest} />;
}
