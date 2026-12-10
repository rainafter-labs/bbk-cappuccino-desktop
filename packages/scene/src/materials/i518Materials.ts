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
    roughness: 0.025,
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

const CRYSTAL_BEVEL_COMPUTE_GLSL = /* glsl */ `
      vec3 keyLn = normalize( vKeyLocalNormal );
      float frontFaceMask = smoothstep( -0.1, 0.15, keyLn.z );
      float xySlope = length( keyLn.xy );
      // Why: append_pillowed_dome 外圈 0.5–1.0 mm 弧面斜边倾角在 10°~43°（xySlope ≈ 0.17~0.68），
      // 用局部法线坡度代替高次 ndotv 菲涅尔，使键帽中央平坦区保持全透、外圈厚斜边清晰呈现迎光亮棱与背光暗槽折射带。
      float bevel = smoothstep( 0.05, 0.52, xySlope ) * frontFaceMask;
      vec2 bevelDir = xySlope > 1e-4 ? ( keyLn.xy / xySlope ) : vec2( 0.0, 1.0 );
      float lightAlign = dot( bevelDir, normalize( vec2( -0.34, 0.94 ) ) );
      float shadowSide = smoothstep( 0.25, -0.75, lightAlign );
      float litSide = smoothstep( -0.10, 0.85, lightAlign );
      float darkCavity = bevel * ( 0.26 + 0.74 * shadowSide );
`;

function patchCrystalBevelShader(material: THREE.MeshPhysicalMaterial, mode: 'thin' | 'ultra', isWhite: boolean): void {
  const prevCompile = material.onBeforeCompile;
  const litR = isWhite ? (mode === 'thin' ? '0.13' : '0.11') : mode === 'thin' ? '0.09' : '0.08';
  const litG = isWhite ? (mode === 'thin' ? '0.135' : '0.115') : mode === 'thin' ? '0.092' : '0.082';
  const litB = isWhite ? (mode === 'thin' ? '0.14' : '0.12') : mode === 'thin' ? '0.095' : '0.085';

  const fragmentTail =
    mode === 'thin'
      ? /* glsl */ `
      #include <opaque_fragment>
${CRYSTAL_BEVEL_COMPUTE_GLSL}
      float ndotv = clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
      float fresnelRim = pow( 1.0 - ndotv, 3.0 );
      gl_FragColor.rgb += vec3( ${litR}, ${litG}, ${litB} ) * ( bevel * litSide * ( 1.0 - 0.5 * fresnelRim ) );
      gl_FragColor.a = clamp( 0.02 + 0.34 * darkCavity + 0.18 * fresnelRim, 0.02, 0.50 );
      `
      : /* glsl */ `
      #include <opaque_fragment>
${CRYSTAL_BEVEL_COMPUTE_GLSL}
      gl_FragColor.rgb *= mix( 1.0, 0.64, darkCavity );
      gl_FragColor.rgb += vec3( ${litR}, ${litG}, ${litB} ) * ( bevel * litSide );
      `;

  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKeyLocalNormal;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvKeyLocalNormal = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKeyLocalNormal;')
      .replace('#include <opaque_fragment>', fragmentTail);
  };
  const versionTag = mode === 'thin' ? 'v4' : 'v2';
  material.customProgramCacheKey = () => `bbk_crystal_keycap_${mode}_bevel_${isWhite ? 'w' : 'b'}_${versionTag}`;
  material.needsUpdate = true;
}

function createThinKeycapMaterial(name: string, isWhite: boolean): THREE.MeshPhysicalMaterial {
  // Why: 使用单峰受控高光与 CustomBlending(One, OneMinusSrcAlpha) 菲涅尔透明水晶键帽，
  // 叠加 3D 枕形斜边折射暗槽与迎光亮棱，兼顾中央字符全透与真机厚亚克力立体边缘。
  const mat = new THREE.MeshPhysicalMaterial({
    name,
    color: new THREE.Color(0x000000),
    roughness: 0.025,
    metalness: 0.0,
    ior: 1.49,
    transmission: 0.0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.045,
    envMapIntensity: 1.15,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  patchCrystalBevelShader(mat, 'thin', isWhite);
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
  setKeypadLed: (level01: number) => void;
  setScreenPowered: (powered: boolean) => void;
  setQuality: (tier: QualityTier) => void;
  setUltraTransmission: (enabled: boolean) => void;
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

    if (objName.includes('ScreenInnerBezel') || matName.includes('ScreenBezel')) {
      // Why: 屏幕黑色空气层遮光内腔壁若开启阴影投射，斜射方向光会在凹槽底部的 LCD 平面切出阴影条纹锯齿；
      // 且 `M_i518_*_ScreenBezel` 名称包含 `Screen`，必须先于 LCD 屏幕分支拦截，防止内腔壁被误贴显示屏内容。
      obj.castShadow = false;
      obj.receiveShadow = true;
      return;
    }

    if (
      objName.includes('ScreenLCD') ||
      matName.endsWith('_Screen') ||
      matName.includes('Screen_LCD') ||
      matName === 'Screen'
    ) {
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
      const isWhite = objName.includes('_White_') || matName.includes('White');
      const ultraMat = (obj.userData.bbkUltraMaterial as THREE.Material | undefined) ?? mat;
      if (ultraMat instanceof THREE.MeshPhysicalMaterial && !ultraMat.userData.bbkCrystalCalibrated) {
        ultraMat.clearcoat = 0.35;
        ultraMat.clearcoatRoughness = 0.045;
        ultraMat.envMapIntensity = 1.15;
        patchCrystalBevelShader(ultraMat, 'ultra', isWhite);
        ultraMat.userData.bbkCrystalCalibrated = true;
      }
      obj.userData.bbkUltraMaterial = ultraMat;
      const thinMat =
        (obj.userData.bbkThinMaterial as THREE.Material | undefined) ??
        createThinKeycapMaterial(`${ultraMat.name || 'CrystalKeycap'}_Thin`, isWhite);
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

    if (
      matName.includes('White_Accent') &&
      activeMat instanceof THREE.MeshStandardMaterial &&
      !activeMat.userData.bbkAccentCalibrated
    ) {
      // Why: 白机键盘三条金属分隔条与软键金属条在正向白色灯箱下易反射发浅，深化金属基色以还原真机古铜质感。
      activeMat.color.multiplyScalar(0.72);
      activeMat.roughness = 0.2;
      activeMat.userData.bbkAccentCalibrated = true;
      activeMat.needsUpdate = true;
    }
    if (activeMat instanceof THREE.MeshStandardMaterial && activeMat.aoMap) {
      activeMat.aoMapIntensity = 1.15;
    }

    setTextureAnisotropy(activeMat, maxAniso);
    applyDirectCreviceAo(activeMat);
    obj.castShadow = true;
    obj.receiveShadow = true;
  });

  const applyCrystalTransmission = (enabled: boolean) => {
    for (const entry of crystalKeycapMeshes) {
      entry.mesh.material = enabled ? entry.ultraMaterial : entry.thinMaterial;
    }
    renderer.transmissionResolutionScale = enabled ? 1.0 : 0.5;
  };

  const applyQuality = (tier: QualityTier) => {
    // Why: Ultra 档默认在静止稳态启用真透射，旋转动态期间由 SceneRenderPipeline 临时切至 thinMaterial 避免二次全场景透射。
    applyCrystalTransmission(tier === 'ultra');
    for (const sh of screenHandles) {
      sh.setQuality(tier);
    }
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
    setUltraTransmission: applyCrystalTransmission,
  };
}

/**
 * 释放当前隐藏变体（White 或 Black）独占的 GPU 纹理缓冲，并将 `needsUpdate` 置为 `true` 以便切回时按需重新上传。
 * // Why: i518 双变体共含 34 张未压缩贴图（含 mipmap 约 340 MB 显存），同一时刻仅展示一台，释放未激活变体可使贴图显存直接减半。
 */
export function releaseInactiveVariantTextures(
  root: THREE.Object3D,
  activeVariantRootName: string,
  inactiveVariantRootName: string,
): void {
  const activeRoot = root.getObjectByName(activeVariantRootName);
  const inactiveRoot = root.getObjectByName(inactiveVariantRootName);
  if (!inactiveRoot) return;

  const activeTextures = new Set<THREE.Texture>();
  const collectTextures = (target: THREE.Object3D, out: Set<THREE.Texture>) => {
    target.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.Material)) continue;
        const rec = mat as unknown as Record<string, unknown>;
        for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
          const tex = rec[slot];
          if (tex instanceof THREE.Texture) {
            out.add(tex);
          }
        }
      }
    });
  };

  if (activeRoot) {
    collectTextures(activeRoot, activeTextures);
  }
  const inactiveTextures = new Set<THREE.Texture>();
  collectTextures(inactiveRoot, inactiveTextures);

  for (const tex of inactiveTextures) {
    if (activeTextures.has(tex)) continue;
    tex.dispose();
    tex.needsUpdate = true;
  }
}

/**
 * 构造高对比度暗室工作室 HDR 环境贴图（`PMREMGenerator` 传入 `sigma = 0` 保留锐利灯箱边缘）。
 * // Why: 将原本 6 盏静态棚拍 `RectAreaLight` 中承担补光、轮廓光与顶部天窗反光的灯箱以线性 HDR 辐亮度精确烘焙进 PMREM，
 * // 消除 64 个 Clearcoat 材质每像素 12 次 LTC 矩形积分，同时保持 B6 校准瓷釉亮度分位与锐利高光轮廓。
 */
export function buildStudioEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  lightingPreset: 'studio' | 'warm' = 'studio',
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const isWarm = lightingPreset === 'warm';
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color().setRGB(
    isWarm ? 0.016 : 0.011,
    isWarm ? 0.012 : 0.013,
    isWarm ? 0.009 : 0.018,
    THREE.LinearSRGBColorSpace,
  );

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  // 对应原 build_i518.py 6 盏棚拍灯箱的方位、立体角与线性 HDR 辐亮度（HalfFloat PMREM 支持 > 1.0 HDR 亮度）
  const panels: Array<{
    pos: [number, number, number];
    look: [number, number, number];
    scale: [number, number, number];
    color: number;
    hdrBoost: number;
  }> = [
    // 左上方主柔光灯箱（协同保留的 1 盏正面主面光）
    {
      pos: [-2.6, 2.9, 1.45],
      look: [0, 0, 0],
      scale: [2.3, 1.8, 1],
      color: isWarm ? 0xffdfc0 : 0xfffaf5,
      hdrBoost: 2.6,
    },
    // 右前方补光灯箱（替代原 Light_Fill_FrontR）
    {
      pos: [2.7, 2.0, 1.75],
      look: [0, 0, 0],
      scale: [2.4, 2.4, 1],
      color: isWarm ? 0xffe7d1 : 0xf2f7ff,
      hdrBoost: 2.55,
    },
    // 水晶键帽高仰角高光板（替代原 Light_Spec_Crystal）
    {
      pos: [-1.7, 2.9, 2.0],
      look: [0, 0, 0],
      scale: [2.5, 1.7, 1],
      color: isWarm ? 0xffe8ce : 0xfffcf9,
      hdrBoost: 2.15,
    },
    // 右后侧强轮廓光板（替代原 Light_Rim_BackR）
    {
      pos: [2.5, 2.2, -2.4],
      look: [0, 0, 0],
      scale: [1.9, 3.1, 1],
      color: isWarm ? 0xffd4ab : 0xfafaff,
      hdrBoost: 3.3,
    },
    // 左后侧轮廓光板（替代原 Light_Rim_BackL）
    {
      pos: [-2.6, 1.9, -2.3],
      look: [0, 0, 0],
      scale: [2.3, 2.9, 1],
      color: isWarm ? 0xffe0c4 : 0xf5f7ff,
      hdrBoost: 2.5,
    },
    // 顶部天窗漫反射柔光板（替代原 Light_Top_Bounce）
    {
      pos: [0.0, 3.4, 0.15],
      look: [0, 0, 0],
      scale: [3.4, 2.2, 1],
      color: isWarm ? 0xfff0dd : 0xffffff,
      hdrBoost: 2.1,
    },
    // 正面压暗反差板（维持金属条与键槽深度反差）
    {
      pos: [0.4, -0.9, 3.0],
      look: [0, 0, 0],
      scale: [2.8, 0.9, 1],
      color: isWarm ? 0x261f1a : 0x20242c,
      hdrBoost: 0.65,
    },
  ];

  for (const p of panels) {
    const col = new THREE.Color(p.color).multiplyScalar(p.hdrBoost);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, toneMapped: false });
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
