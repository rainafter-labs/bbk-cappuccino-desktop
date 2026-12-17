import * as THREE from 'three';
import { expandVariantManifest, type I518ManifestV1, type I518Variant } from '@bbk-cappuccino/device-i518';
import { applyVariantVisibility } from '@/interaction/keypadHit';
import {
  type AppliedMaterialsHandle,
  calibrateI518Materials,
  type QualityTier,
  releaseInactiveVariantTextures,
} from '@/materials/i518Materials';
import type { LcdTextureController } from '@/materials/lcdTexture';
import { batchStaticVariantMeshes } from '@/materials/meshBatcher';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';

export interface InitializePhoneModelParams {
  gltfRoot: THREE.Object3D;
  manifest: I518ManifestV1;
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  lcdController: LcdTextureController;
  quality: QualityTier;
  backlight: number;
  keypadLed: number;
  screenPowered: boolean;
  onFrameCommitted: (renderer: THREE.WebGLRenderer, usedFastPath: boolean) => void;
}

export interface SyncPhoneVariantParams {
  gltfRoot: THREE.Object3D;
  manifest: I518ManifestV1;
  variant: I518Variant;
  scene: THREE.Scene;
}

/**
 * 在原始 GLB 尚未完成材质校准与双变体显隐隔离前隐藏整棵机模子树。
 * // Why: React `setGltfRoot` 提交 `<primitive>` 后，若在初始化完成前触发 rAF，
 * // Three.js 会直接渲染黑白双机共面重叠（Z-fighting）、原始占位时钟贴图与无投影的未校准模型，
 * // 并引发两次全量着色器编译与双变体贴图重复上传。
 */
export function hideUnpreparedPhoneRoot(gltfRoot: THREE.Object3D): void {
  gltfRoot.visible = false;
  gltfRoot.userData.bbkVariantSynced = false;
}

/**
 * 同步完成机模 B6 材质校准、静态壳体合批、初始背光/上电状态写入与渲染协调器注册。
 * 需在首次绘制前（`useLayoutEffect`）调用，确保首帧即按目标画质与状态渲染。
 */
export function initializePhoneModelInScene({
  gltfRoot,
  manifest,
  gl,
  scene,
  lcdController,
  quality,
  backlight,
  keypadLed,
  screenPowered,
  onFrameCommitted,
}: InitializePhoneModelParams): AppliedMaterialsHandle {
  const handle = calibrateI518Materials(gltfRoot, gl, lcdController.texture, quality);
  handle.setBacklight(backlight);
  handle.setKeypadLed(keypadLed);
  handle.setScreenPowered(screenPowered);
  if (!screenPowered) {
    lcdController.clearToStandby();
  }

  batchStaticVariantMeshes(gltfRoot, manifest, 'White');
  batchStaticVariantMeshes(gltfRoot, manifest, 'Black');

  const coordinator = getSceneCoordinator(scene);
  coordinator.phoneRoot = gltfRoot;
  coordinator.ultraTransmissionActive = quality === 'ultra';
  coordinator.motionStableFrames = 1;
  coordinator.flushLcdTexture = (renderer) => lcdController.flushToGpu(renderer);
  coordinator.setUltraTransmissionMode = (enabled) => handle.setUltraTransmission(enabled);
  coordinator.onFrameCommitted = onFrameCommitted;
  coordinator.rebuildGtaoExcludeCache(scene);
  coordinator.markShadowDirty();

  if (gltfRoot.userData.bbkVariantSynced) {
    gltfRoot.visible = true;
  }

  return handle;
}

/**
 * 同步切换白机/黑机可见性、释放隐藏变体独占贴图、更新 LCD 快路径网格索引并显形机模根节点。
 */
export function syncPhoneVariantInScene({ gltfRoot, manifest, variant, scene }: SyncPhoneVariantParams): void {
  applyVariantVisibility(gltfRoot, manifest, variant);
  const activeRootName = manifest.variants[variant];
  const inactiveRootName = manifest.variants[variant === 'White' ? 'Black' : 'White'];
  releaseInactiveVariantTextures(gltfRoot, activeRootName, inactiveRootName);

  const expanded = expandVariantManifest(manifest, variant);
  const activeRoot = gltfRoot.getObjectByName(activeRootName);
  const coordinator = getSceneCoordinator(scene);
  let screenMesh: THREE.Mesh | null = null;
  let bezelMesh: THREE.Mesh | null = null;
  let frontGlassMesh: THREE.Mesh | null = null;

  if (activeRoot) {
    activeRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.name === expanded.screen.node || obj.name.includes('ScreenLCD')) {
        screenMesh = obj;
      } else if (obj.name.includes('ScreenInnerBezel')) {
        bezelMesh = obj;
      } else if (obj.name.includes('FrontGlass')) {
        frontGlassMesh = obj;
      }
    });
  }

  coordinator.activeScreenMesh = screenMesh;
  coordinator.activeScreenBezelMesh = bezelMesh;
  coordinator.activeFrontGlassMesh = frontGlassMesh;
  coordinator.rebuildGtaoExcludeCache(scene);
  coordinator.markShadowDirty();

  // Why: 仅在材质校准、双变体隔离与协调器索引全部就绪后再显形，彻底阻断未校准首帧上屏。
  gltfRoot.userData.bbkVariantSynced = true;
  gltfRoot.visible = true;
}
