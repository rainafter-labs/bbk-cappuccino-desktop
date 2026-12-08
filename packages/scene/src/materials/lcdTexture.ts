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
    // 首帧到来前的暗色待机底色
    for (let i = 0; i < LCD_WIDTH * LCD_HEIGHT; i++) {
      this.rgbaBuffer[i * 4] = 8;
      this.rgbaBuffer[i * 4 + 1] = 10;
      this.rgbaBuffer[i * 4 + 2] = 14;
      this.rgbaBuffer[i * 4 + 3] = 255;
    }

    this.texture = new THREE.DataTexture(
      this.rgbaBuffer,
      LCD_WIDTH,
      LCD_HEIGHT,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.flipY = uvFlipY;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.needsUpdate = true;
  }

  /**
   * 从紧凑型 240x320 RGB24 帧缓冲零分配原地填充至 RGBA DataTexture。
   */
  updateRgb24Frame(rgb24: Uint8Array, width = LCD_WIDTH, height = LCD_HEIGHT): boolean {
    if (width !== LCD_WIDTH || height !== LCD_HEIGHT) {
      return false;
    }
    const expected = LCD_WIDTH * LCD_HEIGHT * 3;
    if (rgb24.byteLength !== expected) {
      return false;
    }
    const dst = this.rgbaBuffer;
    const pixelCount = LCD_WIDTH * LCD_HEIGHT;
    for (let i = 0, s = 0, d = 0; i < pixelCount; i++, s += 3, d += 4) {
      dst[d] = rgb24[s]!;
      dst[d + 1] = rgb24[s + 1]!;
      dst[d + 2] = rgb24[s + 2]!;
      dst[d + 3] = 255;
    }
    this.texture.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
