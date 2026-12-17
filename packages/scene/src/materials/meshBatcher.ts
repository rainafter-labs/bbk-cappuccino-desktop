import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  expandVariantManifest,
  I518_REQUIRED_KEY_IDS,
  type I518ManifestV1,
  type I518Variant,
} from '@bbk-cappuccino/device-i518';

function buildProtectedNodeNames(manifest: I518ManifestV1, variant: I518Variant): Set<string> {
  const expanded = expandVariantManifest(manifest, variant);
  const protectedNames = new Set<string>([expanded.rootNode, expanded.screen.node]);
  for (const keyId of I518_REQUIRED_KEY_IDS) {
    const k = expanded.keys[keyId];
    protectedNames.add(k.node);
    protectedNames.add(k.baseNode);
  }
  for (const anchorName of Object.values(expanded.anchors)) {
    protectedNames.add(anchorName);
  }
  return protectedNames;
}

function getGeometryAttributeSignature(geom: THREE.BufferGeometry): string {
  const names = Object.keys(geom.attributes).sort();
  return `${names.join(',')}|idx:${geom.index ? '1' : '0'}`;
}

/**
 * 在单个变体根节点内对完全静止且共享同一材质实例的非交互壳体零件执行安全几何合批（`mergeGeometries`）。
 * // Why: 单台 i518 含约 64 个独立网格，其中 25+ 个为静态壳体与装饰小件；按材质安全合批可在 100% 保留
 * // 16 组按键、屏幕节点、前玻璃、内腔壁及 5 个外部锚点契约的前提下显著削减每帧 Draw Calls。
 */
export function batchStaticVariantMeshes(
  gltfRoot: THREE.Object3D,
  manifest: I518ManifestV1,
  variant: I518Variant,
): number {
  const expanded = expandVariantManifest(manifest, variant);
  const variantRoot = gltfRoot.getObjectByName(expanded.rootNode);
  if (!variantRoot || variantRoot.userData.bbkStaticBatched) {
    return 0;
  }
  variantRoot.userData.bbkStaticBatched = true;

  const protectedNames = buildProtectedNodeNames(manifest, variant);
  variantRoot.updateMatrixWorld(true);
  const invRootWorld = new THREE.Matrix4().copy(variantRoot.matrixWorld).invert();

  // 按（材质实例 + 阴影开关 + 顶点属性签名）分组，确保合批后材质、UV2、法线与阴影行为 100% 等价
  const buckets = new Map<
    string,
    { material: THREE.Material; castShadow: boolean; receiveShadow: boolean; meshes: THREE.Mesh[] }
  >();
  const matIds = new WeakMap<THREE.Material, number>();
  let nextMatId = 1;

  variantRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!obj.geometry || !(obj.material instanceof THREE.Material)) return;
    const name = obj.name || '';
    if (
      protectedNames.has(name) ||
      name.includes('ScreenLCD') ||
      name.includes('ScreenInnerBezel') ||
      name.includes('FrontGlass') ||
      name.includes('CamLensGlass') ||
      name.includes('CamOuterDarkCollar') ||
      name.includes('CamInnerMetalRing') ||
      name.includes('CamSensor') ||
      name.includes('CamIRFilter') ||
      name.includes('CamApertureStop') ||
      name.includes('CrystalCap') ||
      name.includes('Key_') ||
      name.includes('Dpad') ||
      name.includes('Softkey')
    ) {
      return;
    }
    if (obj.material.transparent) return;

    let matId = matIds.get(obj.material);
    if (!matId) {
      matId = nextMatId++;
      matIds.set(obj.material, matId);
    }
    const sig = `${matId}|c:${obj.castShadow ? 1 : 0}|r:${obj.receiveShadow ? 1 : 0}|${getGeometryAttributeSignature(obj.geometry)}`;
    let bucket = buckets.get(sig);
    if (!bucket) {
      bucket = {
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        meshes: [],
      };
      buckets.set(sig, bucket);
    }
    bucket.meshes.push(obj);
  });

  let savedDrawCalls = 0;
  const relMatrix = new THREE.Matrix4();

  for (const [, bucket] of buckets) {
    if (bucket.meshes.length < 2) continue;

    const clonedGeoms: THREE.BufferGeometry[] = [];
    for (const mesh of bucket.meshes) {
      relMatrix.multiplyMatrices(invRootWorld, mesh.matrixWorld);
      const g = mesh.geometry.clone();
      g.applyMatrix4(relMatrix);
      clonedGeoms.push(g);
    }

    const merged = mergeGeometries(clonedGeoms, false);
    for (const g of clonedGeoms) g.dispose();
    if (!merged) continue;

    const batchedMesh = new THREE.Mesh(merged, bucket.material);
    batchedMesh.name = `i518_${variant}_StaticBatch_${bucket.material.name || 'Mat'}`;
    batchedMesh.castShadow = bucket.castShadow;
    batchedMesh.receiveShadow = bucket.receiveShadow;
    batchedMesh.userData.bbkIsStaticBatch = true;
    variantRoot.add(batchedMesh);

    // 保留原节点在场景树中仅关闭可见性，防止外部契约按节点名查询失败
    for (const mesh of bucket.meshes) {
      mesh.visible = false;
      mesh.userData.bbkMergedIntoBatch = true;
    }
    savedDrawCalls += bucket.meshes.length - 1;
  }

  return savedDrawCalls;
}
