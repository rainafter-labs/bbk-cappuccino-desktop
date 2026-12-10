import * as THREE from 'three';

export const LCD_WIDTH = 240;
export const LCD_HEIGHT = 320;

const IS_LITTLE_ENDIAN = (() => {
  const probe = new Uint32Array([0x01020304]);
  return new Uint8Array(probe.buffer)[0] === 0x04;
})();

export interface LcdDirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class LcdTextureController {
  readonly width = LCD_WIDTH;
  readonly height = LCD_HEIGHT;
  readonly rgbaBuffer: Uint8Array;
  private readonly rgbaU32: Uint32Array;
  private readonly subUploadScratch: Uint8Array;
  readonly texture: THREE.DataTexture;
  private mipmapsEnabled = false;
  private pendingDirtyRect: LcdDirtyRect | null = null;
  private gpuInitialized = false;

  constructor(uvFlipY = false) {
    // Why: Three.js r152+ 已移除 WebGL `RGBFormat`，故预先分配复用的 RGBA 缓冲并在后续帧原地扩展，消除每帧 GC 抖动。
    this.rgbaBuffer = new Uint8Array(LCD_WIDTH * LCD_HEIGHT * 4);
    this.rgbaU32 = new Uint32Array(this.rgbaBuffer.buffer);
    this.subUploadScratch = new Uint8Array(LCD_WIDTH * LCD_HEIGHT * 4);
    this.fillStandbyPattern();

    this.texture = new THREE.DataTexture(
      this.rgbaBuffer,
      LCD_WIDTH,
      LCD_HEIGHT,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    // Why: 正面游玩视角 LCD 映射比通常 >= 1（放大态），关闭动态帧的自动 Mipmap 可消除 30~60Hz 全链 `gl.generateMipmap` 开销；
    // 当相机拉远或大倾角缩小时由 `setMipmapEnabled(true)` 按需切回三线性各向异性 Mipmap，兼顾斜视角锐度与极限性能。
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.flipY = uvFlipY;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.needsUpdate = true;
  }

  /** 根据相机距离/倾角按需切换 Mipmap 链（仅状态变化时触发重编译/上传） */
  setMipmapEnabled(enabled: boolean): void {
    if (this.mipmapsEnabled === enabled) return;
    this.mipmapsEnabled = enabled;
    this.texture.generateMipmaps = enabled;
    this.texture.minFilter = enabled ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  private fillStandbyPattern(): void {
    if (IS_LITTLE_ENDIAN) {
      // 小端序下 RGBA(8, 10, 14, 255) 打包为 0xff0e0a08
      this.rgbaU32.fill(0xff0e0a08);
    } else {
      for (let i = 0; i < LCD_WIDTH * LCD_HEIGHT; i++) {
        const d = i * 4;
        this.rgbaBuffer[d] = 8;
        this.rgbaBuffer[d + 1] = 10;
        this.rgbaBuffer[d + 2] = 14;
        this.rgbaBuffer[d + 3] = 255;
      }
    }
  }

  /** 将屏幕像素清空为关机/未上电暗色底面 */
  clearToStandby(): void {
    this.fillStandbyPattern();
    this.pendingDirtyRect = null;
    this.texture.needsUpdate = true;
  }

  /**
   * 尝试通过 WebGL2 `texSubImage2D` 仅上传脏矩形像素，避免每帧整张 240×320 纹理全量重传。
   * 若纹理尚未首次上传或开启了 Mipmap，则交回 Three.js 默认 `needsUpdate` 全量路径。
   */
  flushToGpu(renderer: THREE.WebGLRenderer): void {
    const rect = this.pendingDirtyRect;
    if (!rect) return;
    this.pendingDirtyRect = null;

    if (this.mipmapsEnabled || !this.gpuInitialized) {
      this.gpuInitialized = true;
      this.texture.needsUpdate = true;
      return;
    }

    const props = renderer.properties.get(this.texture) as Record<string, unknown> | undefined;
    const webglTex = props?.['__webglTexture'] as WebGLTexture | undefined;
    if (!webglTex) {
      this.texture.needsUpdate = true;
      return;
    }

    const gl = renderer.getContext();
    const isFull = rect.x === 0 && rect.y === 0 && rect.width === LCD_WIDTH && rect.height === LCD_HEIGHT;
    const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const prevFlipY = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL) as boolean;

    gl.bindTexture(gl.TEXTURE_2D, webglTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, this.texture.flipY);

    if (isFull) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LCD_WIDTH, LCD_HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, this.rgbaBuffer);
    } else {
      // 将非连续 ROI 行打包进复用 scratch 缓冲后单次 `texSubImage2D` 提交，零 GC 分配
      const rowBytes = rect.width * 4;
      for (let row = 0; row < rect.height; row++) {
        const srcOff = ((rect.y + row) * LCD_WIDTH + rect.x) * 4;
        this.subUploadScratch.set(this.rgbaBuffer.subarray(srcOff, srcOff + rowBytes), row * rowBytes);
      }
      const uploadY = this.texture.flipY ? LCD_HEIGHT - rect.y - rect.height : rect.y;
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        rect.x,
        uploadY,
        rect.width,
        rect.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.subUploadScratch.subarray(0, rect.height * rowBytes),
      );
    }

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, prevFlipY);
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
  }

  /**
   * 从紧凑型 RGB24 全帧或 ROI 局部矩形缓冲零分配原地更新 RGBA DataTexture。
   * 越界或长度不匹配的输入直接返回 `false`，避免污染显存缓冲。
   */
  updateRgb24Frame(rgb24: Uint8Array, width = LCD_WIDTH, height = LCD_HEIGHT, roiX = 0, roiY = 0): boolean {
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      !Number.isInteger(roiX) ||
      !Number.isInteger(roiY) ||
      width <= 0 ||
      height <= 0 ||
      roiX < 0 ||
      roiY < 0 ||
      roiX + width > LCD_WIDTH ||
      roiY + height > LCD_HEIGHT
    ) {
      return false;
    }
    const expected = width * height * 3;
    if (rgb24.byteLength !== expected) {
      return false;
    }

    const isFull = roiX === 0 && roiY === 0 && width === LCD_WIDTH && height === LCD_HEIGHT;
    if (isFull) {
      const pixelCount = LCD_WIDTH * LCD_HEIGHT;
      if (IS_LITTLE_ENDIAN) {
        const dst32 = this.rgbaU32;
        for (let i = 0, s = 0; i < pixelCount; i++, s += 3) {
          dst32[i] = 0xff000000 | (rgb24[s + 2]! << 16) | (rgb24[s + 1]! << 8) | rgb24[s]!;
        }
      } else {
        const dst = this.rgbaBuffer;
        for (let i = 0, s = 0, d = 0; i < pixelCount; i++, s += 3, d += 4) {
          dst[d] = rgb24[s]!;
          dst[d + 1] = rgb24[s + 1]!;
          dst[d + 2] = rgb24[s + 2]!;
          dst[d + 3] = 255;
        }
      }
    } else if (IS_LITTLE_ENDIAN) {
      const dst32 = this.rgbaU32;
      let s = 0;
      for (let row = 0; row < height; row++) {
        let d = (roiY + row) * LCD_WIDTH + roiX;
        for (let col = 0; col < width; col++, s += 3, d++) {
          dst32[d] = 0xff000000 | (rgb24[s + 2]! << 16) | (rgb24[s + 1]! << 8) | rgb24[s]!;
        }
      }
    } else {
      const dst = this.rgbaBuffer;
      let s = 0;
      for (let row = 0; row < height; row++) {
        let d = ((roiY + row) * LCD_WIDTH + roiX) * 4;
        for (let col = 0; col < width; col++, s += 3, d += 4) {
          dst[d] = rgb24[s]!;
          dst[d + 1] = rgb24[s + 1]!;
          dst[d + 2] = rgb24[s + 2]!;
          dst[d + 3] = 255;
        }
      }
    }

    // 合并同一渲染周期内多次到达的脏矩形
    if (!this.pendingDirtyRect) {
      this.pendingDirtyRect = { x: roiX, y: roiY, width, height };
    } else {
      const x1 = Math.min(this.pendingDirtyRect.x, roiX);
      const y1 = Math.min(this.pendingDirtyRect.y, roiY);
      const x2 = Math.max(this.pendingDirtyRect.x + this.pendingDirtyRect.width, roiX + width);
      const y2 = Math.max(this.pendingDirtyRect.y + this.pendingDirtyRect.height, roiY + height);
      this.pendingDirtyRect = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    }

    if (this.mipmapsEnabled || !this.gpuInitialized) {
      this.texture.needsUpdate = true;
    }
    return true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
