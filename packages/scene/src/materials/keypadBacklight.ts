import * as THREE from 'three';

/**
 * 与 `i518Materials.ts` 共享的直接光微缝遮蔽片段，避免键盘自发光材质覆写 `onBeforeCompile` 后丢失 CreviceAO。
 */
export const DIRECT_AO_SNIPPET = /* glsl */ `
#include <aomap_fragment>
#ifdef USE_AOMAP
	float cavityDirect = smoothstep( 0.05, 0.88, ambientOcclusion );
	reflectedLight.directDiffuse *= mix( 0.35, 1.0, cavityDirect );
	reflectedLight.directSpecular *= mix( 0.25, 1.0, cavityDirect );
#endif
`;

const DEFAULT_BG_WHITE_SRGB = new THREE.Vector3(221 / 255, 219 / 255, 214 / 255);
const DEFAULT_BG_BLACK_SRGB = new THREE.Vector3(25 / 255, 26 / 255, 29 / 255);

const KEYPAD_GLYPH_PARS_SNIPPET = /* glsl */ `
#include <emissivemap_pars_fragment>
uniform float uKeypadLed;
uniform float uIsWhiteVariant;
uniform vec3 uKeyBgSrgb;
`;

const KEYPAD_GLYPH_EMISSIVE_SNIPPET = /* glsl */ `
#include <emissivemap_fragment>
#ifdef USE_MAP
	if ( uKeypadLed > 0.001 ) {
		vec3 keyTexLinear = texture2D( map, vMapUv ).rgb;
		vec3 keyTexSrgb = pow( max( keyTexLinear, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
		// Why: 仅依据与按键底色的 sRGB 欧氏色差提取字符掩码，保证亚克力/油墨底面严格零发光。
		float glyphDist = length( keyTexSrgb - uKeyBgSrgb );
		float glyphMask = smoothstep( 0.06, 0.24, glyphDist );

		vec3 glyphGlow;
		if ( uIsWhiteVariant > 0.5 ) {
			// 白机：保留拨号绿与挂机红本色，古铜数字/字母/笔画/OK 虚线圈点亮为真机暖白透光
			float isGreen = smoothstep( 0.08, 0.22, keyTexSrgb.g - max( keyTexSrgb.r, keyTexSrgb.b ) );
			float isRed = smoothstep( 0.28, 0.46, keyTexSrgb.r - keyTexSrgb.g )
				* smoothstep( 0.18, 0.34, keyTexSrgb.r - keyTexSrgb.b );
			vec3 warmWhiteGlow = vec3( 1.08, 0.92, 0.68 );
			vec3 greenGlow = vec3( 0.08, 0.78, 0.24 );
			vec3 redGlow = vec3( 0.96, 0.14, 0.10 );
			glyphGlow = mix( warmWhiteGlow, greenGlow, isGreen );
			glyphGlow = mix( glyphGlow, redGlow, isRed );
			diffuseColor.rgb = mix( diffuseColor.rgb, max( diffuseColor.rgb, vec3( 0.75, 0.68, 0.56 ) ), glyphMask * uKeypadLed * 0.55 );
		} else {
			// 黑机：字符贴图自身即为亮白/翠绿/朱红/暖橙，按本色柔和透光且不照亮黑底
			glyphGlow = keyTexLinear * 1.38;
		}
		totalEmissiveRadiance += glyphGlow * ( glyphMask * uKeypadLed );
	}
#endif
`;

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
      // 仅当边角采样符合预期明暗基调时采用实测底色，否则回退至标定常数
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

export interface KeypadGlyphLedHandle {
  setLevel: (level01: number) => void;
}

/**
 * 为带字符贴图的按键基底材质安装纯字符掩码透光背光着色器（同时保留直接光 CreviceAO）。
 * // Why: 真机按键只有丝印字符与符号透光，整块按键亚克力/塑料底面保持不发光，避免呈现“整块灯箱”失真观感。
 */
export function applyKeypadGlyphBacklight(
  material: THREE.MeshStandardMaterial,
  isWhite: boolean,
): KeypadGlyphLedHandle {
  material.emissive = new THREE.Color(0x000000);
  material.emissiveMap = null;
  material.emissiveIntensity = 1.0;

  const uniforms = {
    uKeypadLed: { value: 0.0 },
    uIsWhiteVariant: { value: isWhite ? 1.0 : 0.0 },
    uKeyBgSrgb: { value: detectTextureCornerBgSrgb(material.map, isWhite) },
  };

  const hasAo = Boolean(material.aoMap);
  material.userData.bbkDirectAoPatched = true;
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <emissivemap_pars_fragment>', KEYPAD_GLYPH_PARS_SNIPPET)
      .replace('#include <emissivemap_fragment>', KEYPAD_GLYPH_EMISSIVE_SNIPPET);
    if (hasAo) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', DIRECT_AO_SNIPPET);
    }
  };
  material.customProgramCacheKey = () => `bbk_keypad_glyph_led_${isWhite ? 'w' : 'b'}_${hasAo ? 'ao' : 'noao'}_v1`;
  material.needsUpdate = true;

  return {
    setLevel(level01: number) {
      uniforms.uKeypadLed.value = Number.isFinite(level01) ? Math.max(0, Math.min(1, level01)) : 0;
    },
  };
}
