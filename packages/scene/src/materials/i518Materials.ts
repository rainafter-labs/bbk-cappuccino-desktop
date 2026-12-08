import * as THREE from 'three';

export type QualityTier = 'ultra' | 'high' | 'low';

// Why: Three.js StandardMaterial 默认仅将 aoMap 作用于环境间接光照；通过 onBeforeCompile 额外调制直接漫反射与高光，复现 B6 缝隙压暗质感。
const DIRECT_AO_SNIPPET = /* glsl */ `
#include <aomap_fragment>
#ifdef USE_AOMAP
	float cavityDirect = smoothstep( 0.05, 0.88, ambientOcclusion );
	reflectedLight.directDiffuse *= mix( 0.35, 1.0, cavityDirect );
	reflectedLight.directSpecular *= mix( 0.25, 1.0, cavityDirect );
#endif
`;

function applyDirectCreviceAo(material: THREE.Material): void {
  const std = material as THREE.MeshStandardMaterial;
  if (!std.aoMap) return;
  if (material.userData.bbkDirectAoPatched) return;
  material.userData.bbkDirectAoPatched = true;
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', DIRECT_AO_SNIPPET);
  };
  material.customProgramCacheKey = () => 'bbk_direct_crevice_ao_v1';
  material.needsUpdate = true;
}

function createFrontGlassMaterial(): THREE.MeshPhysicalMaterial {
  // Why: 前屏幕玻璃片需透出下层 240x320 LCD 像素同时保留边缘菲涅尔反光，故关闭 depthWrite 并使用 CustomBlending(One, OneMinusSrcAlpha)。
  const mat = new THREE.MeshPhysicalMaterial({
    name: 'M_i518_FrontGlass_Fresnel',
    color: new THREE.Color(0x000000),
    roughness: 0.015,
    metalness: 0.0,
    ior: 1.49,
    transmission: 0.0,
    clearcoat: 0.0,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      #include <opaque_fragment>
      float ndotv = clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
      float fresnelAlpha = clamp( 0.04 + 0.96 * pow( 1.0 - ndotv, 5.0 ), 0.04, 0.92 );
      gl_FragColor.a = fresnelAlpha;
      `,
    );
  };
  mat.customProgramCacheKey = () => 'bbk_front_glass_fresnel_v1';
  return mat;
}

function createThinKeycapMaterial(name: string): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    name,
    color: new THREE.Color(0xf8fbff),
    roughness: 0.035,
    metalness: 0.0,
    ior: 1.49,
    transmission: 0.0,
    clearcoat: 0.0,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  return mat;
}

function setTextureAnisotropy(mat: THREE.Material, anisotropy: number): void {
  const rec = mat as unknown as Record<string, unknown>;
  const slots = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'aoMap',
    'emissiveMap',
    'clearcoatMap',
    'clearcoatRoughnessMap',
    'clearcoatNormalMap',
  ];
  for (const slot of slots) {
    const tex = rec[slot];
    if (tex instanceof THREE.Texture) {
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
    }
  }
}

export interface AppliedMaterialsHandle {
  screenMaterials: THREE.MeshStandardMaterial[];
  setBacklight: (level01: number) => void;
  setQuality: (tier: QualityTier) => void;
}

/**
 * 将 B6 校准材质覆盖规则应用至导入的 `i518.optimized.glb` 场景图：
 * - 所有 PBR 贴图启用最高 16x 各向异性过滤
 * - FrontGlass 采用薄玻璃菲涅尔 CustomBlending 覆盖（并禁用阴影投射以免遮蔽 LCD）
 * - CrystalKeycap 在 Ultra 档启用 zero-LOD 真实透射，在 High/Low 档切换为轻量菲涅尔近似以保障帧率
 * - 通过 `onBeforeCompile` 注入直接光 CreviceAO 缝隙调制
 * - 为 LCD 屏幕网格绑定可零分配刷新的 DataTexture
 */
export function calibrateI518Materials(
  root: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
  lcdTexture: THREE.DataTexture,
  initialQuality: QualityTier,
): AppliedMaterialsHandle {
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 1);
  const screenMaterials: THREE.MeshStandardMaterial[] = [];
  const crystalKeycapMeshes: Array<{
    mesh: THREE.Mesh;
    ultraMaterial: THREE.Material;
    thinMaterial: THREE.Material;
  }> = [];

  const frontGlassMat = createFrontGlassMaterial();
  const originalKeycapMats = new WeakMap<THREE.Mesh, THREE.Material>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.Material)) return;
    const matName = mat.name || '';
    const objName = obj.name || '';

    if (matName.includes('Screen') || objName.includes('ScreenLCD')) {
      const screenMat = new THREE.MeshStandardMaterial({
        name: matName || 'M_i518_Screen_LCD',
        color: new THREE.Color(0xffffff),
        map: lcdTexture,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: lcdTexture,
        emissiveIntensity: 0.78,
        roughness: 0.28,
        metalness: 0.0,
      });
      obj.material = screenMat;
      screenMaterials.push(screenMat);
      return;
    }

    if (matName.includes('FrontGlass') || objName.includes('FrontGlass')) {
      obj.material = frontGlassMat;
      obj.castShadow = false;
      obj.receiveShadow = false;
      return;
    }

    if (matName.includes('CrystalKeycap') || objName.includes('CrystalCap')) {
      originalKeycapMats.set(obj, mat);
      setTextureAnisotropy(mat, maxAniso);
      obj.castShadow = false;
      const thinMat = createThinKeycapMaterial(`${matName || 'CrystalKeycap'}_Thin`);
      crystalKeycapMeshes.push({
        mesh: obj,
        ultraMaterial: mat,
        thinMaterial: thinMat,
      });
      return;
    }

    if (matName.includes('LensGlass') || objName.includes('CamLensGlass')) {
      obj.castShadow = false;
    }

    setTextureAnisotropy(mat, maxAniso);
    applyDirectCreviceAo(mat);
    obj.castShadow = true;
    obj.receiveShadow = true;
  });

  const applyQuality = (tier: QualityTier) => {
    for (const entry of crystalKeycapMeshes) {
      entry.mesh.material = tier === 'ultra' ? entry.ultraMaterial : entry.thinMaterial;
    }
    renderer.transmissionResolutionScale = tier === 'ultra' ? 1.0 : 0.5;
  };

  applyQuality(initialQuality);

  return {
    screenMaterials,
    setBacklight(level01: number) {
      const clamped = Math.max(0, Math.min(1, level01));
      const intensity = 0.05 + clamped * 0.85;
      for (const sm of screenMaterials) {
        sm.emissiveIntensity = intensity;
      }
    },
    setQuality: applyQuality,
  };
}

/**
 * 构造高对比度暗室工作室环境贴图（`PMREMGenerator` 传入 `sigma = 0` 保留锐利灯箱边缘）。
 * // Why: 与 `docs/B6_THREEJS_COMPARISON.md` §1 & §5 保持一致，使烤漆与透明键帽高光锐度对齐离线渲染。
 */
export function buildStudioEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0c10);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const panels: Array<{
    pos: [number, number, number];
    look: [number, number, number];
    scale: [number, number, number];
    color: number;
  }> = [
    // 左上方主柔光灯箱
    { pos: [-2.4, 2.1, 2.2], look: [0, 0, 0], scale: [2.4, 1.8, 1], color: 0xffffff },
    // 右侧轮廓高光板
    { pos: [2.8, 1.4, -1.6], look: [0, 0, 0], scale: [1.6, 2.4, 1], color: 0xffe4cc },
    // 顶部冷色窗光反射
    { pos: [0.0, 2.8, -2.5], look: [0, 0, 0], scale: [3.2, 1.2, 1], color: 0xcfe2ff },
    // 正面弱补光条
    { pos: [0.4, -0.8, 3.0], look: [0, 0, 0], scale: [2.8, 0.9, 1], color: 0x566070 },
  ];

  for (const p of panels) {
    const mat = new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(...p.pos);
    mesh.scale.set(...p.scale);
    mesh.lookAt(...p.look);
    envScene.add(mesh);
  }

  const rt = pmrem.fromScene(envScene, 0.0);
  panelGeo.dispose();
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.Material) {
      o.material.dispose();
    }
  });
  pmrem.dispose();
  return rt.texture;
}
