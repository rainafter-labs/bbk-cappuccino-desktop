import * as THREE from 'three';

export type LcdQualityTier = 'ultra' | 'high' | 'low';

export interface LcdScreenMaterialHandle {
  material: THREE.MeshStandardMaterial;
  setBacklight: (level01: number) => void;
  setPowered: (powered: boolean) => void;
  setQuality: (tier: LcdQualityTier) => void;
}

const LCD_MAP_INJECTION = /* glsl */ `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = sampleLcdSharpBilinear( map, vMapUv, uLcdSize );
  diffuseColor *= sampledDiffuseColor;
#endif
`;

const LCD_FRAGMENT_INJECTION = /* glsl */ `
#ifdef USE_EMISSIVEMAP
  vec4 emissiveColor = sampleLcdSharpBilinear( emissiveMap, vEmissiveMapUv, uLcdSize );
  totalEmissiveRadiance *= emissiveColor.rgb;
  float lcdActive = clamp( uPowered * uBacklight, 0.0, 1.0 );
  if ( uGridEnabled > 0.5 ) {
    vec2 pxCoord = vEmissiveMapUv * uLcdSize;
    vec2 fw = max( fwidth( pxCoord ), vec2( 1e-4 ) );
    // Why: 像素栅格与 3× 频率 RGB 子像素分别按独立奈奎斯特阈值淡出，消除微倾视角下的彩色条纹与摩尔纹。
    float gridFade = 1.0 - smoothstep( 0.14, 0.32, max( fw.x, fw.y ) );
    float subpixelFade = 1.0 - smoothstep( 0.22, 0.58, fw.x * 3.0 );
    vec2 cell = fract( pxCoord );
    float maskX = smoothstep( 0.0, 0.14, cell.x ) * ( 1.0 - smoothstep( 0.86, 1.0, cell.x ) );
    float maskY = smoothstep( 0.0, 0.12, cell.y ) * ( 1.0 - smoothstep( 0.88, 1.0, cell.y ) );
    float pixelMask = mix( 1.0, 0.72 + 0.28 * maskX * maskY, gridFade );
    float subX = cell.x * 3.0;
    vec3 subWeights = vec3(
      smoothstep( 0.0, 0.25, subX ) * ( 1.0 - smoothstep( 0.85, 1.15, subX ) ),
      smoothstep( 0.85, 1.15, subX ) * ( 1.0 - smoothstep( 1.85, 2.15, subX ) ),
      smoothstep( 1.85, 2.15, subX ) * ( 1.0 - smoothstep( 2.75, 3.0, subX ) )
    );
    vec3 subpixel = mix( vec3( 1.0 ), 0.78 + 0.66 * subWeights, subpixelFade * 0.65 );
    totalEmissiveRadiance *= pixelMask * subpixel;
    diffuseColor.rgb *= pixelMask;
  }
  if ( uTnShiftEnabled > 0.5 ) {
    vec3 viewDir = normalize( vViewPosition );
    vec3 surfN = normalize( normal );
    float ndotv = clamp( dot( surfN, viewDir ), 0.0, 1.0 );
    float grazing = 1.0 - ndotv;
    float contrastDrop = mix( 1.0, 0.78, smoothstep( 0.18, 0.88, grazing ) );
    vec3 luma = vec3( dot( totalEmissiveRadiance, vec3( 0.2126, 0.7152, 0.0722 ) ) );
    totalEmissiveRadiance = mix( luma, totalEmissiveRadiance, contrastDrop );
    totalEmissiveRadiance *= mix( vec3( 1.0 ), vec3( 1.02, 0.99, 0.90 ), smoothstep( 0.22, 0.92, grazing ) );
    float tiltY = clamp( viewDir.y, -1.0, 1.0 );
    if ( tiltY < -0.20 ) {
      float invAmt = smoothstep( -0.20, -0.78, tiltY ) * 0.20;
      totalEmissiveRadiance = mix( totalEmissiveRadiance, max( vec3( 0.03 ), vec3( 0.26 ) - totalEmissiveRadiance ), invAmt );
    }
  }
  diffuseColor.rgb = mix( vec3( 0.012, 0.014, 0.018 ), diffuseColor.rgb, lcdActive );
  totalEmissiveRadiance *= lcdActive;
#endif
`;

/**
 * 构建带 2009 年 2.4 寸 TFT-TN 液晶像素栅格、子像素微条纹、TN 视角色偏与背光调制的 PBR 屏幕材质。
 * // Why: 基于 `MeshStandardMaterial` + `onBeforeCompile` 注入 Sharp-Bilinear 边界抗锯齿与自定义特性，
 * // 保留主渲染管线的 AgX-MHC 色调映射、硬件各向异性 Mipmap 与 FrontGlass 混合兼容。
 */
export function createLcdScreenMaterial(
  name: string,
  lcdTexture: THREE.DataTexture,
  initialQuality: LcdQualityTier,
): LcdScreenMaterialHandle {
  const uniforms = {
    uLcdSize: { value: new THREE.Vector2(240, 320) },
    uBacklight: { value: 1.0 },
    uPowered: { value: 1.0 },
    uGridEnabled: { value: initialQuality === 'low' ? 0.0 : 1.0 },
    uTnShiftEnabled: { value: initialQuality === 'low' ? 0.0 : 1.0 },
  };

  const material = new THREE.MeshStandardMaterial({
    name,
    // Why: 压低漫反射基底并依靠自发光呈现 LCD 图像，防止强棚拍前光叠加自发光造成正面屏幕泛白眩光。
    color: new THREE.Color(0x262930),
    map: lcdTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: lcdTexture,
    emissiveIntensity: 0.78,
    roughness: 0.3,
    metalness: 0.04,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <emissivemap_pars_fragment>',
        /* glsl */ `
        #include <emissivemap_pars_fragment>
        uniform vec2 uLcdSize;
        uniform float uBacklight;
        uniform float uPowered;
        uniform float uGridEnabled;
        uniform float uTnShiftEnabled;

        // Why: 在放大显示时将插值过渡锁在单个屏幕像素边界内保持点阵锐利，倾斜或缩小时无缝移交原始 UV 梯度与硬件各向异性 Mipmap。
        vec4 sampleLcdSharpBilinear( sampler2D tex, vec2 uv, vec2 lcdSize ) {
          vec2 dx = dFdx( uv );
          vec2 dy = dFdy( uv );
          vec2 px = uv * lcdSize;
          vec2 fw = max( fwidth( px ), vec2( 1e-4 ) );
          vec2 q = px - 0.5;
          vec2 fl = floor( q );
          vec2 fr = fract( q );
          vec2 t = clamp( ( fr - 0.5 ) / min( fw, vec2( 1.0 ) ) + 0.5, 0.0, 1.0 );
          vec2 aaUv = clamp( ( fl + 0.5 + t ) / lcdSize, vec2( 0.5 ) / lcdSize, vec2( 1.0 ) - vec2( 0.5 ) / lcdSize );
          return textureGrad( tex, aaUv, dx, dy );
        }
        `,
      )
      .replace('#include <map_fragment>', LCD_MAP_INJECTION)
      .replace('#include <emissivemap_fragment>', LCD_FRAGMENT_INJECTION);
  };
  material.customProgramCacheKey = () => 'bbk_i518_lcd_tn_v2';

  return {
    material,
    setBacklight(level01: number) {
      const clamped = Number.isFinite(level01) ? Math.max(0, Math.min(1, level01)) : 0;
      uniforms.uBacklight.value = clamped;
    },
    setPowered(powered: boolean) {
      uniforms.uPowered.value = powered ? 1.0 : 0.0;
    },
    setQuality(tier: LcdQualityTier) {
      const highDetail = tier === 'low' ? 0.0 : 1.0;
      uniforms.uGridEnabled.value = highDetail;
      uniforms.uTnShiftEnabled.value = highDetail;
    },
  };
}
