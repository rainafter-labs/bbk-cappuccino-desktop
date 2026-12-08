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

const KEYPAD_GLYPH_PARS_SNIPPET = /* glsl */ `
#include <emissivemap_pars_fragment>
uniform float uKeypadLed;
uniform float uIsWhiteVariant;
uniform vec3 uKeyBgSrgb;
uniform vec2 uHaloRadiusUv;

float evalKeypadGlyphSample(
	sampler2D glyphMap,
	vec2 uv,
	vec3 bgSrgb,
	float isWhite,
	float lodLevel,
	out vec3 coreCol,
	out vec3 haloCol,
	out float isColoredOut,
	out float isGreenOut,
	out float isRedOut
) {
	vec2 safeUv = clamp( uv, vec2( 0.002 ), vec2( 0.998 ) );
	vec3 texLinear = lodLevel > 0.0
		? textureLod( glyphMap, safeUv, lodLevel ).rgb
		: texture2D( glyphMap, safeUv ).rgb;
	vec3 texSrgb = pow( max( texLinear, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
	// Why: 仅依据与按键底色的 sRGB 欧氏色差提取字符掩码，保证亚克力/油墨底面严格零发光。
	float dist = length( texSrgb - bgSrgb );
	float mask = smoothstep( 0.06, 0.23, dist );

	isGreenOut = 0.0;
	isRedOut = 0.0;
	isColoredOut = 0.0;

	if ( isWhite > 0.5 ) {
		isGreenOut = smoothstep( 0.06, 0.18, texSrgb.g - max( texSrgb.r, texSrgb.b ) );
		isRedOut = smoothstep( 0.22, 0.40, texSrgb.r - texSrgb.g )
			* smoothstep( 0.14, 0.30, texSrgb.r - texSrgb.b );
		isColoredOut = max( isGreenOut, isRedOut );

		// Why: 校准白机字符 HDR 亮度区间，避开 AgX-MHC 高亮去饱和区（防止绿/红彩标漂白），
		// 并仅保留克制的高阈值透光对比度与锐利字印轮廓。
		vec3 warmWhiteCore = vec3( 1.92, 1.38, 0.76 );
		vec3 greenCore = vec3( 0.06, 1.75, 0.42 );
		vec3 redCore = vec3( 1.95, 0.20, 0.14 );
		coreCol = mix( warmWhiteCore, greenCore, isGreenOut );
		coreCol = mix( coreCol, redCore, isRedOut );

		vec3 warmWhiteHalo = vec3( 0.74, 0.52, 0.28 );
		vec3 greenHalo = vec3( 0.04, 0.68, 0.18 );
		vec3 redHalo = vec3( 0.78, 0.09, 0.06 );
		haloCol = mix( warmWhiteHalo, greenHalo, isGreenOut );
		haloCol = mix( haloCol, redHalo, isRedOut );
	} else {
		coreCol = texLinear * 1.75;
		haloCol = texLinear * 0.65;
	}
	return mask;
}
`;

const KEYPAD_GLYPH_EMISSIVE_SNIPPET = /* glsl */ `
#include <emissivemap_fragment>
#ifdef USE_MAP
	if ( uKeypadLed > 0.001 ) {
		vec3 coreGlow;
		vec3 _centerHaloCol;
		float isColored;
		float isGreen;
		float isRed;
		float glyphMask = evalKeypadGlyphSample(
			map,
			vMapUv,
			uKeyBgSrgb,
			uIsWhiteVariant,
			0.0,
			coreGlow,
			_centerHaloCol,
			isColored,
			isGreen,
			isRed
		);

		if ( uIsWhiteVariant > 0.5 ) {
			// 仅对暖白数字/笔画/OK圈微调漫反射，严格保护拨号翠绿与挂机宝石红不被米白洗淡
			diffuseColor.rgb = mix(
				diffuseColor.rgb,
				max( diffuseColor.rgb, vec3( 0.86, 0.80, 0.68 ) ),
				glyphMask * ( 1.0 - isColored ) * uKeypadLed * 0.55
			);
			vec3 greenDiffuse = vec3( 0.08, 0.62, 0.22 );
			vec3 redDiffuse = vec3( 0.76, 0.12, 0.09 );
			vec3 tintedColoredDiffuse = mix( greenDiffuse, redDiffuse, isRed / max( isGreen + isRed, 1e-4 ) );
			diffuseColor.rgb = mix(
				diffuseColor.rgb,
				tintedColoredDiffuse,
				glyphMask * isColored * uKeypadLed * 0.50
			);
		}

		// Why: 零额外贴图显存的 8 方向双环微半径 Mipmap 采样，只在笔画与 16 点圆环紧邻区域产生柔和次表面光晕。
		vec3 haloAccum = vec3( 0.0 );
		vec3 _sCore;
		vec3 sHalo;
		float _sColored;
		float _sGreen;
		float _sRed;
		vec2 innerStep = uHaloRadiusUv * 0.48;
		vec2 outerStep = uHaloRadiusUv;

		float m0 = evalKeypadGlyphSample( map, vMapUv + vec2( innerStep.x, 0.0 ), uKeyBgSrgb, uIsWhiteVariant, 1.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m0 * 0.15 );
		float m1 = evalKeypadGlyphSample( map, vMapUv - vec2( innerStep.x, 0.0 ), uKeyBgSrgb, uIsWhiteVariant, 1.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m1 * 0.15 );
		float m2 = evalKeypadGlyphSample( map, vMapUv + vec2( 0.0, innerStep.y ), uKeyBgSrgb, uIsWhiteVariant, 1.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m2 * 0.15 );
		float m3 = evalKeypadGlyphSample( map, vMapUv - vec2( 0.0, innerStep.y ), uKeyBgSrgb, uIsWhiteVariant, 1.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m3 * 0.15 );

		float m4 = evalKeypadGlyphSample( map, vMapUv + outerStep, uKeyBgSrgb, uIsWhiteVariant, 2.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m4 * 0.10 );
		float m5 = evalKeypadGlyphSample( map, vMapUv - outerStep, uKeyBgSrgb, uIsWhiteVariant, 2.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m5 * 0.10 );
		float m6 = evalKeypadGlyphSample( map, vMapUv + vec2( outerStep.x, -outerStep.y ), uKeyBgSrgb, uIsWhiteVariant, 2.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m6 * 0.10 );
		float m7 = evalKeypadGlyphSample( map, vMapUv + vec2( -outerStep.x, outerStep.y ), uKeyBgSrgb, uIsWhiteVariant, 2.4, _sCore, sHalo, _sColored, _sGreen, _sRed );
		haloAccum += sHalo * ( m7 * 0.10 );

		float haloWeight = uIsWhiteVariant > 0.5 ? 0.22 : 0.16;
		totalEmissiveRadiance += ( coreGlow * glyphMask + haloAccum * haloWeight * ( 1.0 - glyphMask * 0.6 ) ) * uKeypadLed;
	}
#endif
`;

function estimateHaloRadiusUv(materialName: string): THREE.Vector2 {
  if (materialName.includes('Keypad')) {
    return new THREE.Vector2(0.28 / 37.0, 0.28 / 22.0);
  }
  if (materialName.includes('Soft')) {
    return new THREE.Vector2(0.26 / 8.5, 0.26 / 17.0);
  }
  if (materialName.includes('DpadOK')) {
    return new THREE.Vector2(0.28 / 7.4, 0.28 / 7.4);
  }
  return new THREE.Vector2(0.012, 0.012);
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
    uHaloRadiusUv: { value: estimateHaloRadiusUv(material.name || '') },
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
  material.customProgramCacheKey = () => `bbk_keypad_glyph_led_${isWhite ? 'w' : 'b'}_${hasAo ? 'ao' : 'noao'}_v4`;
  material.needsUpdate = true;

  return {
    setLevel(level01: number) {
      uniforms.uKeypadLed.value = Number.isFinite(level01) ? Math.max(0, Math.min(1, level01)) : 0;
    },
  };
}
