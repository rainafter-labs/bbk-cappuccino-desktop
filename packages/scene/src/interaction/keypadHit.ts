import * as THREE from 'three';
import {
  expandVariantManifest,
  I518_REQUIRED_KEY_IDS,
  type I518KeyId,
  type I518ManifestV1,
  type I518Variant,
} from '@bbk-cappuccino/device-i518';
import type { KeyTarget } from '@/types';

/** 按键按下时沿局部 -Z 方向的实体下沉行程（0.21 mm，平衡正面按压可读性与不沉壳手感） */
export const KEY_PRESS_DEPTH_METERS = 0.00021;

/** 方向键圆环 / 上下翘板软键按压时的单侧倾斜角（0.038 rad ≈ 2.18°） */
export const KEY_PRESS_TILT_RAD = 0.038;

/** 独立单键（数字键 / OK 键）按压时的轻微仰俯微倾角（0.014 rad ≈ 0.80°），带动正面高光反馈 */
export const KEY_SINGLE_PRESS_TILT_RAD = 0.014;

const tempFrontNormalWorld = new THREE.Vector3();

/** 按键目标映射表（同时保存按 Mesh 查表与线性遍历列表） */
export interface KeyTargetsCollection {
  byMesh: Map<THREE.Object3D, KeyTarget>;
  list: KeyTarget[];
}

/**
 * 判断 3D 对象及其全部祖先节点是否均处于可见状态。
 * // Why: Three.js `Raycaster.intersectObject(group, true)` 默认不会跳过 `visible === false` 的对象或子树，
 * // 而 `gltfRoot` 同时挂载了黑白双变体根节点（非当前变体仅设置 `visible = false`）及合批前隐藏的原网格，
 * // 射线交点序列会混入隐藏变体与隐藏网格，必须按完整祖先链过滤后才能做遮挡判定。
 */
export function isObjectEffectivelyVisible(obj: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * 判断射线是否从手机正面（`phoneRoot` 局部 `+Z` 侧）射入。
 * // Why: i518 实体按键全部位于机身正面 `+Z`；结合壳体遮挡阻断与正面朝向校验双层防线，
 * // 彻底杜绝从背面或极端掠射角穿透后盖/缝隙误触正面键盘。
 */
export function isRayFromPhoneFront(phoneRoot: THREE.Object3D, rayDirectionWorld: THREE.Vector3): boolean {
  phoneRoot.updateWorldMatrix(true, false);
  tempFrontNormalWorld.set(0, 0, 1).transformDirection(phoneRoot.matrixWorld);
  return tempFrontNormalWorld.dot(rayDirectionWorld) < 0;
}

/**
 * 结合最近可见命中遮挡关系与正面朝向校验，解析本次射线拾取是否合法命中按键目标。
 * 会自动忽略隐藏变体或已合批隐藏网格；若最近可见交点为非按键壳体（如后盖、中框、前玻璃）或射线来自机身背面，返回 `null`。
 */
export function resolveVisibleKeyTarget(
  keyTargets: KeyTargetsCollection,
  hitObject: THREE.Object3D,
  phoneRoot: THREE.Object3D,
  rayDirectionWorld: THREE.Vector3,
  intersections?: readonly { object: THREE.Object3D }[],
): KeyTarget | null {
  if (!isObjectEffectivelyVisible(hitObject)) {
    return null;
  }
  if (intersections && intersections.length > 0) {
    const firstVisibleHit = intersections.find((hit) => isObjectEffectivelyVisible(hit.object));
    if (!firstVisibleHit || firstVisibleHit.object !== hitObject) {
      return null;
    }
  }
  const target = keyTargets.byMesh.get(hitObject);
  if (!target) {
    return null;
  }
  if (!isRayFromPhoneFront(phoneRoot, rayDirectionWorld)) {
    return null;
  }
  return target;
}

/** 切换白机/黑机根节点可见性 */
export function applyVariantVisibility(gltfRoot: THREE.Object3D, manifest: I518ManifestV1, variant: I518Variant): void {
  const whiteRoot = gltfRoot.getObjectByName(manifest.variants.White);
  const blackRoot = gltfRoot.getObjectByName(manifest.variants.Black);
  if (whiteRoot) whiteRoot.visible = variant === 'White';
  if (blackRoot) blackRoot.visible = variant === 'Black';
}

/** 根据设备 manifest 绑定当前变体下全部 16 组按键的键帽、底座、静止位姿与键位提示坐标 */
export function buildKeyTargets(
  gltfRoot: THREE.Object3D,
  manifest: I518ManifestV1,
  variant: I518Variant,
): KeyTargetsCollection {
  const map = new Map<THREE.Object3D, KeyTarget>();
  const list: KeyTarget[] = [];

  gltfRoot.updateMatrixWorld(true);
  const tempBox = new THREE.Box3();
  const tempCenter = new THREE.Vector3();

  const expanded = expandVariantManifest(manifest, variant);
  for (const keyId of I518_REQUIRED_KEY_IDS) {
    const k = expanded.keys[keyId];
    const capObj = gltfRoot.getObjectByName(k.node);
    const baseObj = gltfRoot.getObjectByName(k.baseNode);
    if (!capObj || !baseObj) continue;

    // 计算按键键帽中心在 `gltfRoot` 局部坐标系中的位置，供 Alt 键位提示标使用
    tempBox.setFromObject(capObj);
    let hintLocalPos: THREE.Vector3;
    if (tempBox.isEmpty()) {
      hintLocalPos = capObj.position.clone();
    } else {
      tempBox.getCenter(tempCenter);
      hintLocalPos = gltfRoot.worldToLocal(tempCenter.clone());
    }

    const target: KeyTarget = {
      keyId,
      capObj,
      baseObj,
      restCapPos: capObj.position.clone(),
      restBasePos: baseObj.position.clone(),
      restCapRot: capObj.rotation.clone(),
      restBaseRot: baseObj.rotation.clone(),
      hintLocalPos,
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
 * 对所有按键执行按压下沉（0.21 mm）与倾斜/微倾反馈插值动画，并返回本帧是否仍在运动。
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

    const targetZOffset = isDown ? -KEY_PRESS_DEPTH_METERS : 0;
    let targetRx = 0;
    let targetRy = 0;
    if (isDown && target.mode === 'angular') {
      if (activeSemantic === 'UP') targetRx = -KEY_PRESS_TILT_RAD;
      if (activeSemantic === 'DOWN') targetRx = KEY_PRESS_TILT_RAD;
      if (activeSemantic === 'LEFT') targetRy = -KEY_PRESS_TILT_RAD;
      if (activeSemantic === 'RIGHT') targetRy = KEY_PRESS_TILT_RAD;
    } else if (isDown && target.mode === 'rocker_v') {
      if (activeSemantic === 'LSK' || activeSemantic === 'RSK') targetRx = -KEY_PRESS_TILT_RAD;
      if (activeSemantic === 'SEND' || activeSemantic === 'POWER') targetRx = KEY_PRESS_TILT_RAD;
    } else if (isDown) {
      // Why: 独立单键按下时叠加极轻微俯仰（~0.8°），使水晶穹顶高光在正面 Use 视角下产生清晰瞬时位移，增强可感知按压感。
      targetRx = KEY_SINGLE_PRESS_TILT_RAD;
    }

    // Why: 采用非对称阻尼插值，按下瞬时响应干脆、松开后利落回弹，同时避免正视按压显得迟钝。
    const lerpAlpha = isDown ? 0.55 : 0.42;
    const goalZ = target.restCapPos.z + targetZOffset;
    const goalRx = target.restCapRot.x + targetRx;
    const goalRy = target.restCapRot.y + targetRy;

    if (
      Math.abs(target.capObj.position.z - goalZ) > 5e-6 ||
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
