import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

// Why: 保留与原有 UnrealBloomPass 完全一致的 Reinhard 镜面尖峰限幅高通曲线，避免特殊高光角度出现核爆级辉光爆闪。
const PREFILTER_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uSmoothWidth;
varying vec2 vUv;

vec3 fireflyPrefilter( vec3 rgb ) {
  float v = max( dot( rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 );
  float excess = max( v - uThreshold, 0.0 );
  float softExcess = ( excess * excess ) / ( excess + max( uSmoothWidth, 0.25 ) );
  float clampedExcess = softExcess / ( 1.0 + softExcess * 0.85 );
  return rgb * ( clampedExcess / v ) * step( 1e-5, clampedExcess );
}

void main() {
  // 4-tap 盒式预降采样，从源 HDR 缓冲直降至 1/4 屏
  vec2 h = uTexelSize;
  vec3 c0 = fireflyPrefilter( texture2D( tInput, vUv + vec2( -h.x, -h.y ) ).rgb );
  vec3 c1 = fireflyPrefilter( texture2D( tInput, vUv + vec2(  h.x, -h.y ) ).rgb );
  vec3 c2 = fireflyPrefilter( texture2D( tInput, vUv + vec2( -h.x,  h.y ) ).rgb );
  vec3 c3 = fireflyPrefilter( texture2D( tInput, vUv + vec2(  h.x,  h.y ) ).rgb );
  gl_FragColor = vec4( ( c0 + c1 + c2 + c3 ) * 0.25, 1.0 );
}
`;

const DOWNSAMPLE_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uHalfPixel;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D( tInput, vUv ).rgb * 4.0;
  sum += texture2D( tInput, vUv - uHalfPixel ).rgb;
  sum += texture2D( tInput, vUv + uHalfPixel ).rgb;
  sum += texture2D( tInput, vUv + vec2( uHalfPixel.x, -uHalfPixel.y ) ).rgb;
  sum += texture2D( tInput, vUv - vec2( uHalfPixel.x, -uHalfPixel.y ) ).rgb;
  gl_FragColor = vec4( sum * 0.125, 1.0 );
}
`;

const UPSAMPLE_FRAGMENT = /* glsl */ `
uniform sampler2D tInput;
uniform sampler2D tAdd;
uniform vec2 uHalfPixel;
uniform float uRadius;
varying vec2 vUv;

void main() {
  vec2 d = uHalfPixel * uRadius;
  vec3 sum = texture2D( tInput, vUv + vec2( -d.x * 2.0, 0.0 ) ).rgb;
  sum += texture2D( tInput, vUv + vec2( -d.x, d.y ) ).rgb * 2.0;
  sum += texture2D( tInput, vUv + vec2( 0.0, d.y * 2.0 ) ).rgb;
  sum += texture2D( tInput, vUv + vec2( d.x, d.y ) ).rgb * 2.0;
  sum += texture2D( tInput, vUv + vec2( d.x * 2.0, 0.0 ) ).rgb;
  sum += texture2D( tInput, vUv + vec2( d.x, -d.y ) ).rgb * 2.0;
  sum += texture2D( tInput, vUv + vec2( 0.0, -d.y * 2.0 ) ).rgb;
  sum += texture2D( tInput, vUv + vec2( -d.x, -d.y ) ).rgb * 2.0;
  vec3 base = texture2D( tAdd, vUv ).rgb;
  gl_FragColor = vec4( base + sum * ( 1.0 / 12.0 ) * 0.5, 1.0 );
}
`;

/**
 * 3 级紧凑 Dual Kawase Bloom（1/4 屏起跳，共 5 次极小分辨率 Pass，显存带宽约为 12-Pass UnrealBloomPass 的 1/6）。
 * 直接暴露 `bloomTexture` 给 UberOutputPass 叠加，省去独立全屏合成 Pass。
 */
export class DualKawaseBloom {
  private readonly levels: THREE.WebGLRenderTarget[] = [];
  private readonly upLevels: THREE.WebGLRenderTarget[] = [];
  private readonly prefilterMat: THREE.ShaderMaterial;
  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMat: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private sourceW: number;
  private sourceH: number;

  constructor(fullWidth: number, fullHeight: number, hdrOffscreen: boolean) {
    this.sourceW = Math.max(16, fullWidth);
    this.sourceH = Math.max(16, fullHeight);

    const rtOpts: THREE.RenderTargetOptions = {
      type: hdrOffscreen ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };

    // 3 级金字塔：1/4、1/8、1/16 分辨率
    let w = Math.max(8, Math.floor(this.sourceW / 4));
    let h = Math.max(8, Math.floor(this.sourceH / 4));
    for (let i = 0; i < 3; i++) {
      this.levels.push(new THREE.WebGLRenderTarget(w, h, rtOpts));
      if (i < 2) {
        this.upLevels.push(new THREE.WebGLRenderTarget(w, h, rtOpts));
      }
      w = Math.max(4, Math.floor(w / 2));
      h = Math.max(4, Math.floor(h / 2));
    }

    this.prefilterMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / this.sourceW, 1 / this.sourceH) },
        // Why: 高调白色自然光棚拍地面线性亮度可达 ~2.32，将 HDR Bloom 阈值抬升至 2.45，
        // 避免白色无影背景触发全局泛白辉光，同时保留金属镜面尖峰与按键背光的选择性辉光。
        uThreshold: { value: hdrOffscreen ? 2.45 : 1.08 },
        uSmoothWidth: { value: 0.35 },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: PREFILTER_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.downMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: null },
        uHalfPixel: { value: new THREE.Vector2() },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: DOWNSAMPLE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.upMat = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: null },
        tAdd: { value: null },
        uHalfPixel: { value: new THREE.Vector2() },
        uRadius: { value: 0.85 },
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: UPSAMPLE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.fsQuad = new FullScreenQuad(undefined);
  }

  get bloomTexture(): THREE.Texture {
    return this.upLevels[0]!.texture;
  }

  setSize(fullWidth: number, fullHeight: number): void {
    const sw = Math.max(16, fullWidth);
    const sh = Math.max(16, fullHeight);
    if (sw === this.sourceW && sh === this.sourceH) return;
    this.sourceW = sw;
    this.sourceH = sh;
    (this.prefilterMat.uniforms.uTexelSize!.value as THREE.Vector2).set(1 / sw, 1 / sh);

    let w = Math.max(8, Math.floor(sw / 4));
    let h = Math.max(8, Math.floor(sh / 4));
    for (let i = 0; i < this.levels.length; i++) {
      this.levels[i]!.setSize(w, h);
      if (i < this.upLevels.length) {
        this.upLevels[i]!.setSize(w, h);
      }
      w = Math.max(4, Math.floor(w / 2));
      h = Math.max(4, Math.floor(h / 2));
    }
  }

  render(renderer: THREE.WebGLRenderer, sourceTexture: THREE.Texture): void {
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setScissorTest(false);

    // 1. 高通预滤波直降至 1/4 屏
    this.prefilterMat.uniforms.tInput!.value = sourceTexture;
    renderer.setRenderTarget(this.levels[0]!);
    this.fsQuad.material = this.prefilterMat;
    this.fsQuad.render(renderer);

    // 2. Dual Kawase 降采样（1/4 -> 1/8 -> 1/16）
    for (let i = 1; i < this.levels.length; i++) {
      const prev = this.levels[i - 1]!;
      const curr = this.levels[i]!;
      this.downMat.uniforms.tInput!.value = prev.texture;
      (this.downMat.uniforms.uHalfPixel!.value as THREE.Vector2).set(0.5 / prev.width, 0.5 / prev.height);
      renderer.setRenderTarget(curr);
      this.fsQuad.material = this.downMat;
      this.fsQuad.render(renderer);
    }

    // 3. Dual Kawase 升采样叠加（1/16 -> 1/8 -> 1/4）
    const l2 = this.levels[2]!;
    const l1 = this.levels[1]!;
    const l0 = this.levels[0]!;
    const u1 = this.upLevels[1]!;
    const u0 = this.upLevels[0]!;

    this.upMat.uniforms.tInput!.value = l2.texture;
    this.upMat.uniforms.tAdd!.value = l1.texture;
    (this.upMat.uniforms.uHalfPixel!.value as THREE.Vector2).set(0.5 / l2.width, 0.5 / l2.height);
    renderer.setRenderTarget(u1);
    this.fsQuad.material = this.upMat;
    this.fsQuad.render(renderer);

    this.upMat.uniforms.tInput!.value = u1.texture;
    this.upMat.uniforms.tAdd!.value = l0.texture;
    (this.upMat.uniforms.uHalfPixel!.value as THREE.Vector2).set(0.5 / u1.width, 0.5 / u1.height);
    renderer.setRenderTarget(u0);
    this.fsQuad.material = this.upMat;
    this.fsQuad.render(renderer);

    renderer.autoClear = prevAutoClear;
  }

  dispose(): void {
    for (const rt of this.levels) rt.dispose();
    for (const rt of this.upLevels) rt.dispose();
    this.prefilterMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.fsQuad.dispose();
  }
}
