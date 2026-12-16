import * as THREE from 'three';

export interface ScissorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const tempBox = new THREE.Box3();
const tempCorner = new THREE.Vector3();
const boxCorners: ReadonlyArray<[number, number, number]> = [
  [0, 0, 0],
  [0, 0, 1],
  [0, 1, 0],
  [0, 1, 1],
  [1, 0, 0],
  [1, 0, 1],
  [1, 1, 0],
  [1, 1, 1],
];

/**
 * 将三维世界空间包围盒投影为 WebGL 像素坐标下的紧凑 Scissor 裁剪矩形（左下角原点）。
 * // Why: 棚拍场景中手机主体仅占视口 15%~25% 面积，用紧凑屏幕矩形裁剪 GTAO 与局部重绘可直接跳过 75%+ 空白背景计算。
 */
export function projectObjectScissorRect(
  object: THREE.Object3D | null,
  camera: THREE.Camera,
  targetWidth: number,
  targetHeight: number,
  paddingPx = 12,
): ScissorRect | null {
  if (!object || !object.visible || targetWidth <= 0 || targetHeight <= 0) {
    return null;
  }

  tempBox.setFromObject(object);
  if (tempBox.isEmpty()) {
    return null;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let anyInFront = false;

  const min = tempBox.min;
  const max = tempBox.max;

  for (let i = 0; i < 8; i++) {
    const c = boxCorners[i]!;
    tempCorner.set(c[0] ? max.x : min.x, c[1] ? max.y : min.y, c[2] ? max.z : min.z);
    tempCorner.project(camera);
    if (tempCorner.z >= -1 && tempCorner.z <= 1) {
      anyInFront = true;
    }
    if (tempCorner.x < minX) minX = tempCorner.x;
    if (tempCorner.x > maxX) maxX = tempCorner.x;
    if (tempCorner.y < minY) minY = tempCorner.y;
    if (tempCorner.y > maxY) maxY = tempCorner.y;
  }

  if (!anyInFront || maxX < -1 || minX > 1 || maxY < -1 || minY > 1) {
    return null;
  }

  const x0 = Math.max(0, Math.floor((minX + 1) * 0.5 * targetWidth) - paddingPx);
  const y0 = Math.max(0, Math.floor((minY + 1) * 0.5 * targetHeight) - paddingPx);
  const x1 = Math.min(targetWidth, Math.ceil((maxX + 1) * 0.5 * targetWidth) + paddingPx);
  const y1 = Math.min(targetHeight, Math.ceil((maxY + 1) * 0.5 * targetHeight) + paddingPx);

  const width = x1 - x0;
  const height = y1 - y0;
  if (width <= 0 || height <= 0) {
    return null;
  }

  return { x: x0, y: y0, width, height };
}

function matricesDiffer(a: Float32Array | number[], b: Float32Array | number[]): boolean {
  for (let i = 0; i < 16; i++) {
    if (Math.abs(a[i]! - b[i]!) > 1e-6) {
      return true;
    }
  }
  return false;
}

/**
 * 3D 渲染管线脏状态与缓存协调器：
 * - 将舞台几何/相机/灯光变动（`stageDirty`）、阴影投射变动（`shadowDirty`）与纯 LCD 刷帧（`lcdDirty`）解耦；
 * - 管理静止舞台缓存就绪状态、`Ultra` 动态/静止透射切换策略与预缓存对象索引。
 */
export class SceneRenderCoordinator {
  stageDirty = true;
  shadowDirty = true;
  lcdDirty = true;
  stageCacheValid = false;
  stableFrames = 0;
  /** 仅由连续运动（相机移动/旋转、基准旋转、马达震动）清零的稳定计数，与按键微动等普通脏标解耦 */
  motionStableFrames = 1;
  lastFrameUsedFastPath = false;
  /** 本帧是否处于机身连续动画（如基准测试旋转/回正、马达震动） */
  isBodyAnimating = false;
  /** 本帧是否处于连续完整 3D 渲染负载（排除静止态 LCD 局部刷新快路径与单帧 UI 切换） */
  lastFrameContinuousRender = false;
  lastFrameDrawCalls = 0;
  lastFrameTriangles = 0;
  isInteractingMotion = false;
  ultraTransmissionActive = false;

  /** 手机根节点（用于计算 GTAO 裁剪包围盒与静态深度预填充） */
  phoneRoot: THREE.Object3D | null = null;
  /** 当前可见变体的 LCD 屏幕、遮光内腔框与前盖玻璃网格（供 LCD 增量快路径零误差局部覆写） */
  activeScreenMesh: THREE.Mesh | null = null;
  activeScreenBezelMesh: THREE.Mesh | null = null;
  activeFrontGlassMesh: THREE.Mesh | null = null;
  /** 预缓存的 GTAO 隐藏对象列表（消除每帧 `scene.traverse` CPU 遍历） */
  gtaoExcludedObjects: THREE.Object3D[] = [];
  /** 可选钩子：在渲染帧前刷新待上传的 LCD 脏矩形纹理 */
  flushLcdTexture: ((gl: THREE.WebGLRenderer) => void) | null = null;
  /** 可选钩子：运动中临时降级/静止后恢复 Ultra 水晶键帽真透射 */
  setUltraTransmissionMode: ((enabled: boolean) => void) | null = null;
  /** 可选钩子：在最终画面输出到默认帧缓冲后同步低分辨率 2D 镜像背景，供 Liquid Glass 真实折射 3D 场景 */
  onBackdropFrameRendered: ((gl: THREE.WebGLRenderer, force: boolean) => void) | null = null;
  /** 可选钩子：单帧完整渲染并统计完真实 Draw Calls / Triangles 后触发，供 FPS 与诊断指标当帧落账 */
  onFrameCommitted: ((gl: THREE.WebGLRenderer, usedFastPath: boolean) => void) | null = null;

  private lastViewMat = new Float32Array(16);
  private lastProjMat = new Float32Array(16);
  private cameraInitialized = false;

  markStageDirty(affectShadow = false): void {
    this.stageDirty = true;
    this.stageCacheValid = false;
    this.stableFrames = 0;
    if (affectShadow) {
      this.shadowDirty = true;
    }
  }

  markShadowDirty(): void {
    this.shadowDirty = true;
    this.stageDirty = true;
    this.stageCacheValid = false;
    this.stableFrames = 0;
  }

  markLcdDirty(): void {
    this.lcdDirty = true;
  }

  /**
   * 检测相机世界逆矩阵与投影矩阵是否变动；任何微小位移或 FOV 阻尼都会自动将舞台置脏。
   */
  syncCameraMotion(camera: THREE.Camera): boolean {
    camera.updateMatrixWorld();
    const viewElems = camera.matrixWorldInverse.elements;
    const projElems = camera.projectionMatrix.elements;
    if (
      !this.cameraInitialized ||
      matricesDiffer(viewElems, this.lastViewMat) ||
      matricesDiffer(projElems, this.lastProjMat)
    ) {
      this.lastViewMat.set(viewElems);
      this.lastProjMat.set(projElems);
      this.cameraInitialized = true;
      // Why: 仅相机移动不会改变平行光与手机的相对位置，因此无需重绘 ShadowMap；但需清零 motionStableFrames 供 Ultra 动态降级判断。
      this.motionStableFrames = 0;
      this.markStageDirty(false);
      this.isInteractingMotion = true;
      return true;
    }
    this.isInteractingMotion = false;
    return false;
  }

  /** 扫描场景并缓存 GTAO 排除对象列表（仅在模型加载、变体或背景可见性变更时执行） */
  rebuildGtaoExcludeCache(scene: THREE.Scene): void {
    const excluded: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if (
        obj.name.includes('FrontGlass') ||
        obj.name.includes('CamLensGlass') ||
        obj.name.includes('CrystalCap') ||
        obj.userData.bbkExcludeFromGtao === true
      ) {
        excluded.push(obj);
      }
    });
    this.gtaoExcludedObjects = excluded;
  }
}

export function getSceneCoordinator(scene: THREE.Scene): SceneRenderCoordinator {
  let coord = scene.userData.bbkRenderCoordinator as SceneRenderCoordinator | undefined;
  if (!coord) {
    coord = new SceneRenderCoordinator();
    scene.userData.bbkRenderCoordinator = coord;
  }
  return coord;
}
