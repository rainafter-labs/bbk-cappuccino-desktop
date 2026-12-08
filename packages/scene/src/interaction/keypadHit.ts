import * as THREE from 'three';
import {
  expandVariantManifest,
  I518_REQUIRED_KEY_IDS,
  type I518KeyId,
  type I518ManifestV1,
  type I518Variant,
} from '@bbk-cappuccino/device-i518';
import type { KeyTarget } from '@/types';

/** 按键目标映射表（同时保存按 Mesh 查表与线性遍历列表） */
export interface KeyTargetsCollection {
  byMesh: Map<THREE.Object3D, KeyTarget>;
  list: KeyTarget[];
}

/** 切换白机/黑机根节点可见性 */
export function applyVariantVisibility(gltfRoot: THREE.Object3D, manifest: I518ManifestV1, variant: I518Variant): void {
  const whiteRoot = gltfRoot.getObjectByName(manifest.variants.White);
  const blackRoot = gltfRoot.getObjectByName(manifest.variants.Black);
  if (whiteRoot) whiteRoot.visible = variant === 'White';
  if (blackRoot) blackRoot.visible = variant === 'Black';
}

/** 根据设备 manifest 绑定当前变体下全部 16 组按键的键帽、底座及其静止位姿 */
export function buildKeyTargets(
  gltfRoot: THREE.Object3D,
  manifest: I518ManifestV1,
  variant: I518Variant,
): KeyTargetsCollection {
  const map = new Map<THREE.Object3D, KeyTarget>();
  const list: KeyTarget[] = [];

  const expanded = expandVariantManifest(manifest, variant);
  for (const keyId of I518_REQUIRED_KEY_IDS) {
    const k = expanded.keys[keyId];
    const capObj = gltfRoot.getObjectByName(k.node);
    const baseObj = gltfRoot.getObjectByName(k.baseNode);
    if (!capObj || !baseObj) continue;
    const target: KeyTarget = {
      keyId,
      capObj,
      baseObj,
      restCapPos: capObj.position.clone(),
      restBasePos: baseObj.position.clone(),
      restCapRot: capObj.rotation.clone(),
      restBaseRot: baseObj.rotation.clone(),
      mode: k.mode,
      map: k.map,
    };
    map.set(capObj, target);
    map.set(baseObj, target);
    list.push(target);
  }
  return { byMesh: map, list };
}

/**
 * 将射线拾取的三维碰撞点解析为 MT6235B 语义按键。
 * // Why: i518 的导航环（DPAD）为四向一体圆环、`SOFTKEY_L/R` 为上下翘板一体键，需在局部坐标系下按象限/上下半区拆分。
 */
export function resolveSemanticKeyFromHit(
  target: KeyTarget,
  hitObject: THREE.Object3D,
  worldPoint: THREE.Vector3,
): string {
  if (!target.mode || !target.map) {
    return target.keyId;
  }
  const local = hitObject.worldToLocal(worldPoint.clone());
  if (target.mode === 'angular') {
    const deg = (Math.atan2(local.y, local.x) * 180) / Math.PI;
    // map 顺序契约: ["RIGHT", "UP", "LEFT", "DOWN"]
    if (deg >= -45 && deg < 45) return target.map[0] ?? 'RIGHT';
    if (deg >= 45 && deg < 135) return target.map[1] ?? 'UP';
    if (deg >= -135 && deg < -45) return target.map[3] ?? 'DOWN';
    return target.map[2] ?? 'LEFT';
  }
  // rocker_v 翘板键: 上半区对应 map[0] (LSK/RSK)，下半区对应 map[1] (SEND/POWER)
  return local.y >= 0 ? (target.map[0] ?? target.keyId) : (target.map[1] ?? target.keyId);
}

/**
 * 对所有按键执行按压下沉（0.28 mm）与方向键倾斜插值动画，并返回本帧是否仍在运动。
 */
export function stepKeyAnimations(
  targets: readonly KeyTarget[],
  pressedPointerKeys: ReadonlyMap<number, { semanticKey: string; keyId: I518KeyId }>,
  activePressedKeys: ReadonlySet<string> | undefined,
): boolean {
  let anyAnimating = false;
  for (const target of targets) {
    let isDown = false;
    let activeSemantic = '';
    for (const [, p] of pressedPointerKeys) {
      if (p.keyId === target.keyId) {
        isDown = true;
        activeSemantic = p.semanticKey;
      }
    }
    if (!isDown && activePressedKeys && activePressedKeys.size > 0) {
      if (!target.map && activePressedKeys.has(target.keyId)) {
        isDown = true;
        activeSemantic = target.keyId;
      } else if (target.map) {
        for (const candidate of target.map) {
          if (activePressedKeys.has(candidate)) {
            isDown = true;
            activeSemantic = candidate;
            break;
          }
        }
      }
    }

    const targetZOffset = isDown ? -0.00028 : 0;
    let targetRx = 0;
    let targetRy = 0;
    if (isDown && target.mode === 'angular') {
      if (activeSemantic === 'UP') targetRx = -0.055;
      if (activeSemantic === 'DOWN') targetRx = 0.055;
      if (activeSemantic === 'LEFT') targetRy = -0.055;
      if (activeSemantic === 'RIGHT') targetRy = 0.055;
    } else if (isDown && target.mode === 'rocker_v') {
      if (activeSemantic === 'LSK' || activeSemantic === 'RSK') targetRx = -0.055;
      if (activeSemantic === 'SEND' || activeSemantic === 'POWER') targetRx = 0.055;
    }

    const lerpAlpha = 0.45;
    const goalZ = target.restCapPos.z + targetZOffset;
    const goalRx = target.restCapRot.x + targetRx;
    const goalRy = target.restCapRot.y + targetRy;

    if (
      Math.abs(target.capObj.position.z - goalZ) > 1e-5 ||
      Math.abs(target.capObj.rotation.x - goalRx) > 1e-4 ||
      Math.abs(target.capObj.rotation.y - goalRy) > 1e-4
    ) {
      anyAnimating = true;
    }

    target.capObj.position.z = THREE.MathUtils.lerp(target.capObj.position.z, goalZ, lerpAlpha);
    target.baseObj.position.z = THREE.MathUtils.lerp(
      target.baseObj.position.z,
      target.restBasePos.z + targetZOffset,
      lerpAlpha,
    );
    target.capObj.rotation.x = THREE.MathUtils.lerp(target.capObj.rotation.x, goalRx, lerpAlpha);
    target.baseObj.rotation.x = THREE.MathUtils.lerp(
      target.baseObj.rotation.x,
      target.restBaseRot.x + targetRx,
      lerpAlpha,
    );
    target.capObj.rotation.y = THREE.MathUtils.lerp(target.capObj.rotation.y, goalRy, lerpAlpha);
    target.baseObj.rotation.y = THREE.MathUtils.lerp(
      target.baseObj.rotation.y,
      target.restBaseRot.y + targetRy,
      lerpAlpha,
    );
  }
  return anyAnimating;
}
