import * as THREE from 'three';

/**
 * 与 `i518Materials.ts` 共享的直接光微缝遮蔽片段，避免键盘自发光材质覆写 `onBeforeCompile` 后丢失 CreviceAO。
 */
export const DIRECT_AO_SNIPPET = /* glsl */ `
#include <aomap_fragment>
#ifdef USE_AOMAP
	// Why: 深化 2048² CreviceAO 直接光微缝遮蔽，保留金属分隔条与键槽沟槽的高反差立体阴影。
	float cavityDirect = smoothstep( 0.06, 0.94, ambientOcclusion );
	reflectedLight.directDiffuse *= mix( 0.16, 1.0, cavityDirect );
	reflectedLight.directSpecular *= mix( 0.14, 1.0, cavityDirect );
#endif
`;

const DEFAULT_BG_WHITE_SRGB = new THREE.Vector3(221 / 255, 219 / 255, 214 / 255);
const DEFAULT_BG_BLACK_SRGB = new THREE.Vector3(25 / 255, 26 / 255, 29 / 255);

// 预烘焙键盘发光贴图缓存：多个按键共享同一张 Keypad BaseColor 贴图时只烘焙一次
const bakedGlowCache = new WeakMap<THREE.Texture, THREE.CanvasTexture>();

const KEYPAD_BAKED_PARS_SNIPPET = /* glsl */ `
#include <emissivemap_pars_fragment>
uniform float uKeypadLed;
uniform float uIsWhiteVariant;
uniform sampler2D uKeypadGlowMap;
uniform float uUseBakedGlow;
uniform vec3 uKeyBgSrgb;
`;

const KEYPAD_BAKED_EMISSIVE_SNIPPET = /* glsl */ `
#include <emissivemap_fragment>
#ifdef USE_MAP
	if ( uKeypadLed > 0.001 ) {
		if ( uUseBakedGlow > 0.5 ) {
			// Why: 加载期已将字符掩码与柔和次表面光晕预烘焙进 uKeypadGlowMap，运行时从 9 次采样 + 9 次 pow 降至单次采样。
			vec4 baked = texture2D( uKeypadGlowMap, vMapUv );
			float glyphMask = baked.a;
			vec3 glowLinear = baked.rgb * 2.15;
			if ( uIsWhiteVariant > 0.5 ) {
				diffuseColor.rgb = mix(
					diffuseColor.rgb,
					max( diffuseColor.rgb, baked.rgb * 0.92 ),
					glyphMask * uKeypadLed * 0.52
				);
			}
			totalEmissiveRadiance += glowLinear * uKeypadLed;
		} else {
			// 无 Canvas 环境（如 Node 单测）的极简 1-tap 兜底路径
			vec3 texLinear = texture2D( map, vMapUv ).rgb;
			vec3 texSrgb = sqrt( max( texLinear, vec3( 0.0 ) ) );
			float dist = length( texSrgb - uKeyBgSrgb );
			float glyphMask = smoothstep( 0.06, 0.23, dist );
			vec3 coreCol = uIsWhiteVariant > 0.5 ? vec3( 1.92, 1.38, 0.76 ) : texLinear * 1.75;
			totalEmissiveRadiance += coreCol * glyphMask * uKeypadLed;
		}
	}
#endif
`;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function detectTextureCornerBgSrgb(tex: THREE.Texture | null | undefined, isWhite: boolean): THREE.Vector3 {
  const fallback = (isWhite ? DEFAULT_BG_WHITE_SRGB : DEFAULT_BG_BLACK_SRGB).clone();
  if (!tex || typeof document === 'undefined') return fallback;

  const img = tex.image as
    | { width?: number; height?: number }
    | HTMLImageElement
    | HTMLCanvasElement
    | ImageBitmap
    | undefined;
  if (!img || !img.width || !img.height) return fallback;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    ctx.drawImage(img as CanvasImageSource, 0, 0, 1, 1, 0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    if (data.length >= 3) {
      const r = data[0]! / 255;
      const g = data[1]! / 255;
      const b = data[2]! / 255;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if ((isWhite && luma > 0.65) || (!isWhite && luma < 0.25)) {
        return new THREE.Vector3(r, g, b);
      }
    }
  } catch {
    // 离屏或测试环境不可读像素时回退标定底色
  }
  return fallback;
}

/**
 * 一次性在 CPU Canvas 预烘焙字符发光核心与高斯次表面光晕贴图（按源贴图复用缓存），
 * 将运行期每像素 9 次贴图采样 + 9 次 `pow(rgb, 1/2.2)` 彻底压缩为 1 次线性纹理读取。
 */
function bakeKeypadGlowTexture(
  sourceTex: THREE.Texture | null | undefined,
  isWhite: boolean,
  bgSrgb: THREE.Vector3,
): THREE.CanvasTexture | null {
  if (!sourceTex || typeof document === 'undefined') return null;
  const cached = bakedGlowCache.get(sourceTex);
  if (cached) return cached;

  const img = sourceTex.image as
    | { width?: number; height?: number }
    | HTMLImageElement
    | HTMLCanvasElement
    | ImageBitmap
    | undefined;
  if (!img || !img.width || !img.height) return null;

  try {
    // 降采至最高 512px 宽，兼顾锐利字印掩码与极低显存（< 1 MB）
    const scale = Math.min(0.5, 512 / Math.max(img.width, img.height));
    const w = Math.max(32, Math.round(img.width * scale));
    const h = Math.max(32, Math.round(img.height * scale));

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return null;
    srcCtx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const pixels = srcCtx.getImageData(0, 0, w, h).data;

    const coreCanvas = document.createElement('canvas');
    coreCanvas.width = w;
    coreCanvas.height = h;
    const coreCtx = coreCanvas.getContext('2d');
    if (!coreCtx) return null;
    const coreImg = coreCtx.createImageData(w, h);
    const coreData = coreImg.data;

    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = w;
    haloCanvas.height = h;
    const haloCtx = haloCanvas.getContext('2d');
    if (!haloCtx) return null;

    const bgR = bgSrgb.x;
    const bgG = bgSrgb.y;
    const bgB = bgSrgb.z;

    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      const r = pixels[o]! / 255;
      const g = pixels[o + 1]! / 255;
      const b = pixels[o + 2]! / 255;
      const dr = r - bgR;
      const dg = g - bgG;
      const db = b - bgB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      const mask = smoothstep(0.06, 0.23, dist);

      if (mask <= 0.001) {
        coreData[o] = 0;
        coreData[o + 1] = 0;
        coreData[o + 2] = 0;
        coreData[o + 3] = 0;
        continue;
      }

      let cr = 0;
      let cg = 0;
      let cb = 0;
      if (isWhite) {
        const isGreen = smoothstep(0.06, 0.18, g - Math.max(r, b));
        const isRed = smoothstep(0.22, 0.4, r - g) * smoothstep(0.14, 0.3, r - b);
        // 归一至 0..1 区间存储，着色器侧乘 2.15 还原 HDR 发光亮度
        cr = 0.893;
        cg = 0.642;
        cb = 0.353;
        cr = cr * (1 - isGreen) + 0.028 * isGreen;
        cg = cg * (1 - isGreen) + 0.814 * isGreen;
        cb = cb * (1 - isGreen) + 0.195 * isGreen;
        cr = cr * (1 - isRed) + 0.907 * isRed;
        cg = cg * (1 - isRed) + 0.093 * isRed;
        cb = cb * (1 - isRed) + 0.065 * isRed;
      } else {
        // 黑机将字符 sRGB 转线性近似并放大
        cr = Math.min(1, r * r * 0.85);
        cg = Math.min(1, g * g * 0.85);
        cb = Math.min(1, b * b * 0.85);
      }

      coreData[o] = Math.round(clamp01(cr * mask) * 255);
      coreData[o + 1] = Math.round(clamp01(cg * mask) * 255);
      coreData[o + 2] = Math.round(clamp01(cb * mask) * 255);
      coreData[o + 3] = Math.round(clamp01(mask) * 255);
    }

    coreCtx.putImageData(coreImg, 0, 0);

    // 叠加轻微高斯次表面扩散光晕并写回最终纹理（RGB = core + halo, A = core mask）
    haloCtx.clearRect(0, 0, w, h);
    haloCtx.filter = `blur(${Math.max(1.5, w * 0.0055).toFixed(1)}px)`;
    haloCtx.globalAlpha = isWhite ? 0.32 : 0.24;
    haloCtx.drawImage(coreCanvas, 0, 0);
    haloCtx.filter = 'none';
    haloCtx.globalAlpha = 1.0;

    const haloPixels = haloCtx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      const mask = coreData[o + 3]! / 255;
      const haloScale = 1 - mask * 0.6;
      coreData[o] = Math.min(255, Math.round(coreData[o]! + haloPixels[o]! * haloScale));
      coreData[o + 1] = Math.min(255, Math.round(coreData[o + 1]! + haloPixels[o + 1]! * haloScale));
      coreData[o + 2] = Math.min(255, Math.round(coreData[o + 2]! + haloPixels[o + 2]! * haloScale));
    }
    coreCtx.putImageData(coreImg, 0, 0);

    const bakedTex = new THREE.CanvasTexture(coreCanvas);
    bakedTex.flipY = sourceTex.flipY;
    bakedTex.wrapS = sourceTex.wrapS;
    bakedTex.wrapT = sourceTex.wrapT;
    bakedTex.colorSpace = THREE.NoColorSpace;
    bakedTex.minFilter = THREE.LinearFilter;
    bakedTex.magFilter = THREE.LinearFilter;
    bakedTex.generateMipmaps = false;
    bakedTex.needsUpdate = true;

    bakedGlowCache.set(sourceTex, bakedTex);
    return bakedTex;
  } catch {
    return null;
  }
}

export interface KeypadGlyphLedHandle {
  setLevel: (level01: number) => void;
}

const dummyBlackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
dummyBlackTex.needsUpdate = true;

/**
 * 为带字符贴图的按键基底材质安装纯字符掩码透光背光着色器（同时保留直接光 CreviceAO）。
 * // Why: 真机按键只有丝印字符与符号透光，通过加载期一次性预烘焙发光掩码+光晕贴图，
 * // 兼顾柔和次表面透光质感与极低片元采样开销（9-tap -> 1-tap）。
 */
export function applyKeypadGlyphBacklight(
  material: THREE.MeshStandardMaterial,
  isWhite: boolean,
): KeypadGlyphLedHandle {
  material.emissive = new THREE.Color(0x000000);
  material.emissiveMap = null;
  material.emissiveIntensity = 1.0;

  const bgSrgb = detectTextureCornerBgSrgb(material.map, isWhite);
  const bakedGlow = bakeKeypadGlowTexture(material.map, isWhite, bgSrgb);

  const uniforms = {
    uKeypadLed: { value: 0.0 },
    uIsWhiteVariant: { value: isWhite ? 1.0 : 0.0 },
    uKeypadGlowMap: { value: bakedGlow ?? dummyBlackTex },
    uUseBakedGlow: { value: bakedGlow ? 1.0 : 0.0 },
    uKeyBgSrgb: { value: bgSrgb },
  };

  const hasAo = Boolean(material.aoMap);
  material.userData.bbkDirectAoPatched = true;
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <emissivemap_pars_fragment>', KEYPAD_BAKED_PARS_SNIPPET)
      .replace('#include <emissivemap_fragment>', KEYPAD_BAKED_EMISSIVE_SNIPPET);
    if (hasAo) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', DIRECT_AO_SNIPPET);
    }
  };
  material.customProgramCacheKey = () =>
    `bbk_keypad_glyph_led_baked_${isWhite ? 'w' : 'b'}_${hasAo ? 'ao' : 'noao'}_v5`;
  material.needsUpdate = true;

  return {
    setLevel(level01: number) {
      uniforms.uKeypadLed.value = Number.isFinite(level01) ? Math.max(0, Math.min(1, level01)) : 0;
    },
  };
}
