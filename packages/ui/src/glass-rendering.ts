let rendering = true;
let epoch = 0;
const contexts = new Set<WebGL2RenderingContext>();

export function setGlassRendering(enabled: boolean) {
  if (rendering === enabled) return;
  rendering = enabled;
  epoch += 1;
  if (!enabled) {
    for (const context of contexts) context.getExtension('WEBGL_lose_context')?.loseContext();
    contexts.clear();
  }
}

// Why: 经典 2D 和减少透明度模式保留组件的 CSS 降级，两套玻璃渲染器均不申请显卡上下文。
export function createGlassContext(canvas: HTMLCanvasElement, options: WebGLContextAttributes) {
  if (!rendering) return null;
  const context = canvas.getContext('webgl2', options);
  if (context) {
    contexts.add(context);
    canvas.addEventListener('webglcontextlost', () => contexts.delete(context), { once: true });
  }
  return context;
}

export function isGlassRenderingEnabled() {
  return rendering;
}

export function glassRenderingEpoch() {
  return epoch;
}
