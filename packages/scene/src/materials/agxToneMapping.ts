import * as THREE from 'three';

let patched = false;

const AGX_MHC_GLSL = /* glsl */ `
vec3 agxMediumHighContrastApprox( vec3 v ) {
	vec3 y = vec3( -445.193945 );
	y = y * v + 1613.515563;
	y = y * v - 2208.637453;
	y = y * v + 1343.793322;
	y = y * v - 262.428303;
	y = y * v - 78.712582;
	y = y * v + 44.558713;
	y = y * v - 6.201739;
	y = y * v + 0.295901;
	y = y * v - 0.002867;
	return clamp( y, 0.0, 1.0 );
}

vec3 CustomToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826 ),
		vec3( -0.11060664309660323, 1.157823702216272, -0.11060664309660294 ),
		vec3( -0.016493938717834573, -0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = -12.47393;
	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );
	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxMediumHighContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	return clamp( color, 0.0, 1.0 );
}
`;

/**
 * 向 Three.js 的 `THREE.CustomToneMapping` 着色器片段注入 Blender 5.3 的
 * `AgX - Medium High Contrast` 9 阶多项式近似曲线（对齐 B6 渲染对比基准，MAE = 0.74 sRGB）。
 * 多次调用保持幂等。
 * // Why: Three.js 原生内置的 AgX 与 Blender Medium High Contrast 观感差异显著，注入多项式可精准对齐 Blender 真源离线烘焙色彩。
 */
export function installAgxMediumHighContrastToneMapping(): void {
  if (patched) return;
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const marker = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  if (chunk.includes(marker)) {
    THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(marker, AGX_MHC_GLSL);
  } else if (!chunk.includes('agxMediumHighContrastApprox')) {
    THREE.ShaderChunk.tonemapping_pars_fragment = `${chunk}\n${AGX_MHC_GLSL}`;
  }
  patched = true;
}

let transmissionPatched = false;

/**
 * 将 `getTransmissionSample` 的 mipmap LOD 钳制在 `0.0`，使 Ultra 画质下透明水晶键帽折射时下层字符保持清晰不糊化（B6 校准方案）。
 * // Why: WebGL 默认按粗糙度×IOR 读取高层 mip，对于微粗糙度的超清键帽会导致下层字体过度模糊。
 */
export function installZeroLodTransmissionPatch(): void {
  if (transmissionPatched) return;
  const chunk = THREE.ShaderChunk.transmission_pars_fragment;
  const target = 'float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );';
  if (chunk.includes(target)) {
    THREE.ShaderChunk.transmission_pars_fragment = chunk.replace(target, 'float lod = 0.0;');
  }
  transmissionPatched = true;
}
