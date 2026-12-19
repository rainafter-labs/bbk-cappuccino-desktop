interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Damage {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SceneView {
  sceneGlass?: boolean;
  visible: boolean;
  repaint?: boolean;
  sceneBox?: Box;
}

function intersection(a: Box, b: Box): Box | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

// Why: 仅用于以不透明 3D 画布为底图的玻璃。普通 DOM 玻璃继续使用原有快照与缓存策略。
export class SceneBackdrop {
  private mirror?: HTMLCanvasElement;
  private viewport?: DOMRect;
  private revision = 0;
  private requestFull?: () => void;

  // Why: 弹层可能在 LCD 停止刷新后才展开，此时镜像中只有先前可见的区域是最新的。
  reveal() {
    if (this.mirror?.isConnected) this.requestFull?.();
    this.requestFull = undefined;
  }

  update(
    source: HTMLCanvasElement,
    mirror: HTMLCanvasElement,
    damage: Damage | null,
    views: Iterable<SceneView>,
    requestFull?: () => void,
  ) {
    const { width, height } = source;
    if (!width || !height) return false;
    const rect = mirror.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const scale = Math.min(0.5, 640 / width);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const old = this.viewport;
    const full =
      !damage ||
      this.mirror !== mirror ||
      mirror.width !== w ||
      mirror.height !== h ||
      !old ||
      old.width !== rect.width ||
      old.height !== rect.height ||
      old.left !== rect.left ||
      old.top !== rect.top;
    // Why: WebGL 的裁剪框从左下角计数，玻璃使用视口 CSS 像素。保留边缘滤波所需的相邻像素。
    const changed = full
      ? rect
      : {
          left: rect.left + (damage.x * rect.width) / width - 2,
          right: rect.left + ((damage.x + damage.width) * rect.width) / width + 2,
          top: rect.bottom - ((damage.y + damage.height) * rect.height) / height - 2,
          bottom: rect.bottom - (damage.y * rect.height) / height + 2,
        };
    this.requestFull = full ? undefined : requestFull;
    let region: Box | null = full ? rect : null;
    for (const view of views) {
      if (!view.visible) continue;
      if (full) {
        view.repaint = true;
        continue;
      }
      if (!view.sceneBox) continue;
      const part = intersection(view.sceneBox, changed);
      if (!part) continue;
      view.repaint = true;
      if (!region) region = part;
      else {
        region.left = Math.min(region.left, part.left);
        region.right = Math.max(region.right, part.right);
        region.top = Math.min(region.top, part.top);
        region.bottom = Math.max(region.bottom, part.bottom);
      }
    }
    if (!region) return false;
    // Why: 合并各控件的取样范围，每个场景帧最多跨画布复制一次，按镜像像素取整避免接缝。
    const x = Math.max(0, Math.floor(((region.left - rect.left) * w) / rect.width));
    const y = Math.max(0, Math.floor(((region.top - rect.top) * h) / rect.height));
    const dw = Math.min(w, Math.ceil(((region.right - rect.left) * w) / rect.width)) - x;
    const dh = Math.min(h, Math.ceil(((region.bottom - rect.top) * h) / rect.height)) - y;
    if (dw <= 0 || dh <= 0) return false;
    if (mirror.width !== w) mirror.width = w;
    if (mirror.height !== h) mirror.height = h;
    const ctx = mirror.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(source, (x * width) / w, (y * height) / h, (dw * width) / w, (dh * height) / h, x, y, dw, dh);
    this.mirror = mirror;
    this.viewport = rect;
    this.revision++;
    return true;
  }

  sample(box: Box) {
    const rect = this.viewport;
    if (!this.mirror?.isConnected || !rect) return null;
    // Why: WebGL 上传时翻转了 Y 轴。各透镜只改变 UV 范围，共享同一张纹理及其模糊层级。
    return {
      canvas: this.mirror,
      revision: this.revision,
      x: (box.left - rect.left) / rect.width,
      y: (rect.bottom - box.bottom) / rect.height,
      width: (box.right - box.left) / rect.width,
      height: (box.bottom - box.top) / rect.height,
      density: this.mirror.width / rect.width,
    };
  }
}
