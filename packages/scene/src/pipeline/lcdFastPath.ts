import * as THREE from 'three';
import { projectObjectScissorRect, type ScissorRect } from '@/pipeline/renderCoordinator';

const LCD_OVERLAY_LAYER = 2;

export interface LcdFastPathParams {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  stageCacheTarget: THREE.WebGLRenderTarget;
  screenMesh: THREE.Mesh;
  frontGlassMesh: THREE.Mesh;
  physW: number;
  physH: number;
  onRendered?: (rect: ScissorRect) => void;
}

/**
 * 在静态舞台缓存上以 Stencil 像素级精确遮罩执行 LCD 局部增量合成（仅 2 Draw Calls）。
 * // Why: 手机倾斜时 `ScreenLCD` 的 2D AABB Scissor 会覆盖屏幕外围前盖，而 `FrontGlass` 覆盖整块正面面板。
 * // 通过 Stencil 两步法（Pass 1 仅绘制不透明 ScreenLCD 并在通过深度测试处写入 stencil=1；
 * // Pass 2 仅在 stencil===1 处叠加一次 FrontGlass），确保屏幕外机身像素 0 次写入、屏幕内像素每次精确混合 1 次，
 * // 彻底杜绝多次刷帧在屏幕外累积出锐利边缘的反光/暗灰矩形。
 */
export function renderLcdFastPathWithStencil({
  gl,
  scene,
  camera,
  stageCacheTarget,
  screenMesh,
  frontGlassMesh,
  physW,
  physH,
  onRendered,
}: LcdFastPathParams): boolean {
  const lcdScissor = projectObjectScissorRect(screenMesh, camera, physW, physH, 2);
  if (!lcdScissor) {
    return false;
  }

  const prevAutoClear = gl.autoClear;
  const prevShadowEnabled = gl.shadowMap.enabled;
  const prevBg = scene.background;
  const prevMask = camera.layers.mask;
  const screenMat = screenMesh.material as THREE.Material;
  const glassMat = frontGlassMesh.material as THREE.Material;

  const prevScreenDepthWrite = screenMat.depthWrite;
  const prevScreenDepthFunc = screenMat.depthFunc;
  const prevScreenStencilWrite = screenMat.stencilWrite;
  const prevScreenStencilWriteMask = screenMat.stencilWriteMask;
  const prevScreenStencilFunc = screenMat.stencilFunc;
  const prevScreenStencilRef = screenMat.stencilRef;
  const prevScreenStencilFuncMask = screenMat.stencilFuncMask;
  const prevScreenStencilFail = screenMat.stencilFail;
  const prevScreenStencilZFail = screenMat.stencilZFail;
  const prevScreenStencilZPass = screenMat.stencilZPass;

  const prevGlassStencilWrite = glassMat.stencilWrite;
  const prevGlassStencilWriteMask = glassMat.stencilWriteMask;
  const prevGlassStencilFunc = glassMat.stencilFunc;
  const prevGlassStencilRef = glassMat.stencilRef;
  const prevGlassStencilFuncMask = glassMat.stencilFuncMask;
  const prevGlassStencilFail = glassMat.stencilFail;
  const prevGlassStencilZFail = glassMat.stencilZFail;
  const prevGlassStencilZPass = glassMat.stencilZPass;

  camera.layers.set(LCD_OVERLAY_LAYER);
  scene.background = null;
  gl.shadowMap.enabled = false;
  gl.autoClear = false;
  gl.toneMapping = THREE.NoToneMapping;

  screenMat.depthWrite = false;
  screenMat.depthFunc = THREE.LessEqualDepth;
  screenMat.stencilWrite = true;
  screenMat.stencilWriteMask = 0xff;
  screenMat.stencilFunc = THREE.AlwaysStencilFunc;
  screenMat.stencilRef = 1;
  screenMat.stencilFuncMask = 0xff;
  screenMat.stencilFail = THREE.KeepStencilOp;
  screenMat.stencilZFail = THREE.KeepStencilOp;
  screenMat.stencilZPass = THREE.ReplaceStencilOp;

  // Why: Three.js WebGLState 仅在 `material.stencilWrite === true` 时才调用 `gl.enable(gl.STENCIL_TEST)`；
  // 因此只读模板测试必须设 `stencilWrite = true` 配合 `stencilWriteMask = 0x00` 与 `KeepStencilOp`。
  glassMat.stencilWrite = true;
  glassMat.stencilWriteMask = 0x00;
  glassMat.stencilFunc = THREE.EqualStencilFunc;
  glassMat.stencilRef = 1;
  glassMat.stencilFuncMask = 0xff;
  glassMat.stencilFail = THREE.KeepStencilOp;
  glassMat.stencilZFail = THREE.KeepStencilOp;
  glassMat.stencilZPass = THREE.KeepStencilOp;

  try {
    gl.setRenderTarget(stageCacheTarget);
    gl.setScissor(lcdScissor.x, lcdScissor.y, lcdScissor.width, lcdScissor.height);
    gl.setScissorTest(true);
    // Why: 确保模板写掩码为 0xff 后再清零 Scissor 内模板缓冲，避免上一帧的 0x00 掩码导致 gl.clear 无效。
    gl.state?.buffers?.stencil?.setMask?.(0xff);
    gl.state?.buffers?.stencil?.setClear?.(0);
    gl.clear(false, false, true);

    // Pass 1：仅绘制不透明 LCD 屏幕像素并标记 Stencil = 1
    screenMesh.layers.enable(LCD_OVERLAY_LAYER);
    frontGlassMesh.layers.disable(LCD_OVERLAY_LAYER);
    gl.render(scene, camera);

    // Pass 2：仅在 Stencil === 1 的可见 LCD 像素上叠加一次前玻璃菲涅尔反射
    screenMesh.layers.disable(LCD_OVERLAY_LAYER);
    frontGlassMesh.layers.enable(LCD_OVERLAY_LAYER);
    gl.render(scene, camera);
    onRendered?.(lcdScissor);
    return true;
  } finally {
    screenMesh.layers.disable(LCD_OVERLAY_LAYER);
    frontGlassMesh.layers.disable(LCD_OVERLAY_LAYER);
    gl.setScissorTest(false);

    screenMat.depthWrite = prevScreenDepthWrite;
    screenMat.depthFunc = prevScreenDepthFunc;
    screenMat.stencilWrite = prevScreenStencilWrite;
    screenMat.stencilWriteMask = prevScreenStencilWriteMask;
    screenMat.stencilFunc = prevScreenStencilFunc;
    screenMat.stencilRef = prevScreenStencilRef;
    screenMat.stencilFuncMask = prevScreenStencilFuncMask;
    screenMat.stencilFail = prevScreenStencilFail;
    screenMat.stencilZFail = prevScreenStencilZFail;
    screenMat.stencilZPass = prevScreenStencilZPass;

    glassMat.stencilWrite = prevGlassStencilWrite;
    glassMat.stencilWriteMask = prevGlassStencilWriteMask;
    glassMat.stencilFunc = prevGlassStencilFunc;
    glassMat.stencilRef = prevGlassStencilRef;
    glassMat.stencilFuncMask = prevGlassStencilFuncMask;
    glassMat.stencilFail = prevGlassStencilFail;
    glassMat.stencilZFail = prevGlassStencilZFail;
    glassMat.stencilZPass = prevGlassStencilZPass;

    camera.layers.mask = prevMask;
    scene.background = prevBg;
    gl.shadowMap.enabled = prevShadowEnabled;
    gl.autoClear = prevAutoClear;
  }
}
