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

// Why: Three.js 的透射通道不会采样其他透射网格。各层从内到外混合，保留曲面反光和深层衰减。
const cameraOptics = {
  rear: { order: 2, ior: 1.54, roughness: 0.075, opacity: 0.42, tint: [0.27, 0.24, 0.37] },
  middle: { order: 3, ior: 1.6, roughness: 0.058, opacity: 0.26, tint: [0.3, 0.34, 0.46] },
  front: { order: 4, ior: 1.56, roughness: 0.042, opacity: 0.14, tint: [0.46, 0.45, 0.55] },
  cover: { order: 5, ior: 1.52, roughness: 0.015, opacity: 0.03, tint: [0.25, 0.26, 0.28] },
} as const;

function createCameraGlassMaterial(role: keyof typeof cameraOptics): THREE.MeshPhysicalMaterial {
  const { ior, roughness, opacity, tint } = cameraOptics[role];
  const mat = new THREE.MeshPhysicalMaterial({
    name: `M_i518_CamGlass_${role}`,
    color: new THREE.Color(0x000000),
    roughness,
    metalness: 0.0,
    ior,
    transmission: 0.0,
    opacity,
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
      float fresnel = pow( 1.0 - ndotv, 5.0 );
      gl_FragColor.rgb *= mix( vec3( ${tint.join(', ')} ), vec3( 0.85 ), fresnel );
      gl_FragColor.a = mix( opacity, 0.90, fresnel );
      `,
    );
  };
  mat.customProgramCacheKey = () => `bbk_cam_glass_${role}_v2`;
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
  const cameraGlass = {
    cover: createCameraGlassMaterial('cover'),
    front: createCameraGlassMaterial('front'),
    middle: createCameraGlassMaterial('middle'),
    rear: createCameraGlassMaterial('rear'),
  };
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

    if (matName.includes('CamCoverGlass') || matName.includes('LensGlass') || objName.includes('CamLensGlass')) {
      // Why: 必须显式 return 防止被底部通用分支覆写回 castShadow=true，并按由内向外设置 renderOrder。
      let role: keyof typeof cameraOptics = 'front';
      if (objName.includes('_Cover') || matName.includes('CamCoverGlass')) role = 'cover';
      else if (objName.includes('_Rear') || matName.includes('RearLensGlass')) role = 'rear';
      else if (objName.includes('_Middle') || matName.includes('MiddleLensGlass')) role = 'middle';
      obj.material = cameraGlass[role];
      obj.renderOrder = cameraOptics[role].order;
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.userData.bbkExcludeFromGtao = true;
      return;
    }

    if (objName.includes('CamSensor') || objName.includes('CamApertureStop') || objName.includes('CamIRFilter')) {
      // Why: 旧版资产的传感器带有虹彩。实时渲染以暗色滤光片封底，避免透射缓冲再次采样芯片。
      if (objName.endsWith('_CamSensor') || objName.includes('CamIRFilter')) {
        if (mat instanceof THREE.MeshStandardMaterial) mat.envMapIntensity = 0.25;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.iridescence = 0;
          mat.transmission = 0;
          mat.needsUpdate = true;
        }
      }
      setTextureAnisotropy(mat, maxAniso);
      obj.castShadow = false;
      obj.receiveShadow = false;
      return;
    }

    if (objName.includes('CamInnerMetalRing') || objName.includes('CamOuterDarkCollar')) {
      // Why: 镜片内沿的黑色过渡环与下弯金/银内壁紧贴外玻璃内侧，关闭低分辨率方向光阴影避免锯齿黑边。
      setTextureAnisotropy(mat, maxAniso);
      applyDirectCreviceAo(mat);
      obj.castShadow = false;
      obj.receiveShadow = false;
      return;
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
    if (
      matName.includes('AcousticMesh') &&
      activeMat instanceof THREE.MeshStandardMaterial &&
      !activeMat.userData.bbkAcousticCalibrated
    ) {
      // Why: 背面扬声器与圆孔采用深黑色细织哑光防尘网罩，保持低环境反射与极克制的暗灰微绒光泽，避免在棚拍光下泛灰。
      activeMat.metalness = 0.0;
      activeMat.roughness = 0.9;
      activeMat.envMapIntensity = 0.45;
      if (activeMat instanceof THREE.MeshPhysicalMaterial) {
        activeMat.sheen = 0.22;
        activeMat.sheenRoughness = 0.78;
        activeMat.sheenColor.setRGB(0.055, 0.055, 0.06);
      }
      activeMat.userData.bbkAcousticCalibrated = true;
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
    // Why: Ultra 档在静止与镜头旋转全程均保持真透射材质，避免旋转起停时切换材质造成全按键集体“按压”假象。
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

export { buildStudioEnvironmentMap } from '@/environment/studioEnvironmentMap';
