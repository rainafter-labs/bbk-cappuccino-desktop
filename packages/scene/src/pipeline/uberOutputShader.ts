import * as THREE from 'three';

const UBER_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

const UBER_FRAGMENT_BASE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform float uGtaoEnabled;
uniform float uGtaoBlend;
uniform float uBloomEnabled;
uniform float uBloomStrength;
varying vec2 vUv;

void main() {
  vec4 baseColor = texture2D( tScene, vUv );
  vec3 col = baseColor.rgb;
  if ( uGtaoEnabled > 0.5 ) {
    float ao = texture2D( tAo, vUv ).r;
    col *= mix( 1.0, ao, uGtaoBlend );
  }
  if ( uBloomEnabled > 0.5 ) {
    col += texture2D( tBloom, vUv ).rgb * uBloomStrength;
  }
  gl_FragColor = vec4( col, 1.0 );
  __TONE_AND_COLORSPACE__
}
`;

const COPY_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D( tDiffuse, vUv );
}
`;

/**
 * 构建合并 `GTAO 混合 + Dual Kawase Bloom 叠加 + 可选 AgX-MHC 色调映射与 sRGB 编码` 的单 Pass 终结材质。
 * // Why: 将原本分散的 GTAO Copy/Blend、Bloom Composite 与 OutputPass 合并为一次全屏读写，显著削减显存带宽。
 */
export function createUberOutputMaterial(applyToneMappingAndSrgb: boolean): THREE.ShaderMaterial {
  const tail = applyToneMappingAndSrgb ? '#include <tonemapping_fragment>\n  #include <colorspace_fragment>' : '';
  return new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tAo: { value: null },
      tBloom: { value: null },
      uGtaoEnabled: { value: 0.0 },
      uGtaoBlend: { value: 0.48 },
      uBloomEnabled: { value: 0.0 },
      uBloomStrength: { value: 0.14 },
    },
    vertexShader: UBER_VERTEX,
    fragmentShader: UBER_FRAGMENT_BASE.replace('__TONE_AND_COLORSPACE__', tail),
    depthTest: false,
    depthWrite: false,
    toneMapped: applyToneMappingAndSrgb,
  });
}

/** 创建极轻量的线性颜色直拷材质（用于 MSAA resolve 后一次性写入静态舞台底图缓存） */
export function createLinearCopyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
    },
    vertexShader: UBER_VERTEX,
    fragmentShader: COPY_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}
