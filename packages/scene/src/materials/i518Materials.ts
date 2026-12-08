import * as THREE from 'three';
import { applyKeypadGlyphBacklight, DIRECT_AO_SNIPPET, type KeypadGlyphLedHandle } from '@/materials/keypadBacklight';
import { createLcdScreenMaterial, type LcdScreenMaterialHandle } from '@/materials/lcdScreenMaterial';

export type QualityTier = 'ultra' | 'high' | 'low';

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
  return new THREE.MeshPhysicalMaterial({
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
  setKeypadLed: (level01: number) => void;
  setScreenPowered: (powered: boolean) => void;
  setQuality: (tier: QualityTier) => void;
}

/**
 * 将 B6 校准材质覆盖规则应用至导入的 `i518.optimized.glb` 场景图，并绑定 P1 屏幕着色器与按键背光联动：
 * - 所有 PBR 贴图启用最高 16x 各向异性过滤
 * - FrontGlass 采用薄玻璃菲涅尔 CustomBlending 覆盖（并禁用阴影投射以免遮蔽 LCD）
 * - CrystalKeycap 在 Ultra 档启用 zero-LOD 真实透射，在 High/Low 档切换为轻量菲涅尔近似以保障帧率
 * - 按键基底 `*_Base` 单独关联 `keypad_led` 柔和背光自发光，不干扰机身壳体 B6 校准外观
 * - 为 LCD 屏幕网格挂载自定义 TFT-TN 像素栅格/视角色偏材质
 */
export function calibrateI518Materials(
  root: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
  lcdTexture: THREE.DataTexture,
  initialQuality: QualityTier,
): AppliedMaterialsHandle {
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 1);
  const screenMaterials: THREE.MeshStandardMaterial[] = [];
  const screenHandles: LcdScreenMaterialHandle[] = [];
  const keypadLedHandles: KeypadGlyphLedHandle[] = [];
  const seenKeypadHandles = new Set<KeypadGlyphLedHandle>();
  const crystalKeycapMeshes: Array<{
    mesh: THREE.Mesh;
    ultraMaterial: THREE.Material;
    thinMaterial: THREE.Material;
  }> = [];

  const frontGlassMat = createFrontGlassMaterial();
  const clonedKeyBaseMats = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.Material)) return;
    const matName = mat.name || '';
    const objName = obj.name || '';

    if (matName.includes('Screen') || objName.includes('ScreenLCD')) {
      lcdTexture.anisotropy = maxAniso;
      lcdTexture.needsUpdate = true;
      const lcdHandle = createLcdScreenMaterial(matName || 'M_i518_Screen_LCD', lcdTexture, initialQuality);
      obj.material = lcdHandle.material;
      screenMaterials.push(lcdHandle.material);
      screenHandles.push(lcdHandle);
      return;
    }

    if (matName.includes('FrontGlass') || objName.includes('FrontGlass')) {
      obj.material = frontGlassMat;
      obj.castShadow = false;
      obj.receiveShadow = false;
      return;
    }

    if (matName.includes('CrystalKeycap') || objName.includes('CrystalCap')) {
      const ultraMat = (obj.userData.bbkUltraMaterial as THREE.Material | undefined) ?? mat;
      obj.userData.bbkUltraMaterial = ultraMat;
      const thinMat =
        (obj.userData.bbkThinMaterial as THREE.Material | undefined) ??
        createThinKeycapMaterial(`${ultraMat.name || 'CrystalKeycap'}_Thin`);
      obj.userData.bbkThinMaterial = thinMat;
      setTextureAnisotropy(ultraMat, maxAniso);
      obj.castShadow = false;
      crystalKeycapMeshes.push({
        mesh: obj,
        ultraMaterial: ultraMat,
        thinMaterial: thinMat,
      });
      return;
    }

    if (matName.includes('LensGlass') || objName.includes('CamLensGlass')) {
      obj.castShadow = false;
    }

    let activeMat = mat;
    // Why: 仅带字符贴图（`mat.map != null`）的按键基底参与字符透光背光，排除无贴图的方向键外环 `DpadRing_Base`。
    const isGlyphKeyBase =
      objName.endsWith('_Base') &&
      !objName.includes('DpadRing') &&
      (objName.includes('Key_') || objName.includes('Dpad') || objName.includes('Softkey')) &&
      mat instanceof THREE.MeshStandardMaterial &&
      mat.map instanceof THREE.Texture;

    if (isGlyphKeyBase) {
      const existingHandle = mat.userData.bbkKeypadHandle as KeypadGlyphLedHandle | undefined;
      if (existingHandle) {
        if (!seenKeypadHandles.has(existingHandle)) {
          seenKeypadHandles.add(existingHandle);
          keypadLedHandles.push(existingHandle);
        }
      } else {
        let cloned = clonedKeyBaseMats.get(mat);
        if (!cloned) {
          cloned = mat.clone();
          const isWhite = objName.includes('_White_') || matName.includes('White');
          const handle = applyKeypadGlyphBacklight(cloned, isWhite);
          cloned.userData.bbkKeypadHandle = handle;
          clonedKeyBaseMats.set(mat, cloned);
          seenKeypadHandles.add(handle);
          keypadLedHandles.push(handle);
        }
        obj.material = cloned;
        activeMat = cloned;
      }
    }

    setTextureAnisotropy(activeMat, maxAniso);
    applyDirectCreviceAo(activeMat);
    obj.castShadow = true;
    obj.receiveShadow = true;
  });

  const applyQuality = (tier: QualityTier) => {
    for (const entry of crystalKeycapMeshes) {
      entry.mesh.material = tier === 'ultra' ? entry.ultraMaterial : entry.thinMaterial;
    }
    for (const sh of screenHandles) {
      sh.setQuality(tier);
    }
    renderer.transmissionResolutionScale = tier === 'ultra' ? 1.0 : 0.5;
  };

  applyQuality(initialQuality);

  return {
    screenMaterials,
    setBacklight(level01: number) {
      for (const sh of screenHandles) {
        sh.setBacklight(level01);
      }
    },
    setKeypadLed(level01: number) {
      for (const handle of keypadLedHandles) {
        handle.setLevel(level01);
      }
    },
    setScreenPowered(powered: boolean) {
      for (const sh of screenHandles) {
        sh.setPowered(powered);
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
