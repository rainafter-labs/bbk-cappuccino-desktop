import * as THREE from 'three';

export const LCD_WIDTH = 240;
export const LCD_HEIGHT = 320;

export class LcdTextureController {
  readonly width = LCD_WIDTH;
  readonly height = LCD_HEIGHT;
  readonly rgbaBuffer: Uint8Array;
  readonly texture: THREE.DataTexture;

  constructor(uvFlipY = false) {
    // Why: Three.js r152+ 已移除 WebGL `RGBFormat`，故预先分配复用的 RGBA 缓冲并在后续帧原地扩展，消除每帧 GC 抖动。
    this.rgbaBuffer = new Uint8Array(LCD_WIDTH * LCD_HEIGHT * 4);
    this.fillStandbyPattern();

    this.texture = new THREE.DataTexture(
      this.rgbaBuffer,
      LCD_WIDTH,
      LCD_HEIGHT,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.flipY = uvFlipY;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.needsUpdate = true;
  }

  private fillStandbyPattern(): void {
    for (let i = 0; i < LCD_WIDTH * LCD_HEIGHT; i++) {
      const d = i * 4;
      this.rgbaBuffer[d] = 8;
      this.rgbaBuffer[d + 1] = 10;
      this.rgbaBuffer[d + 2] = 14;
      this.rgbaBuffer[d + 3] = 255;
    }
  }

  /** 将屏幕像素清空为关机/未上电暗色底面 */
  clearToStandby(): void {
    this.fillStandbyPattern();
    this.texture.needsUpdate = true;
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

    const dst = this.rgbaBuffer;
    if (roiX === 0 && roiY === 0 && width === LCD_WIDTH && height === LCD_HEIGHT) {
      const pixelCount = LCD_WIDTH * LCD_HEIGHT;
      for (let i = 0, s = 0, d = 0; i < pixelCount; i++, s += 3, d += 4) {
        dst[d] = rgb24[s]!;
        dst[d + 1] = rgb24[s + 1]!;
        dst[d + 2] = rgb24[s + 2]!;
        dst[d + 3] = 255;
      }
    } else {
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

    this.texture.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
