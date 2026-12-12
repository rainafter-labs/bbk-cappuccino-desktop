import * as THREE from 'three';

/**
 * 构造高对比度商业棚拍 HDR 环境贴图（`PMREMGenerator` 传入 `sigma = 0` 保留柔光箱锐利过渡边缘）。
 * // Why: 采用「低底噪暗室穹顶 + 高仰角前上/侧上柔光箱 + 相机视线平视带负补光旗板」物理布光分离策略：
 * // 1) 相机正后方与水平视线反射带（y ∈ [-1.2, +0.6], +Z）保持低辐亮度负补光，使黑色钢琴烤漆正面反射深邃黑位而非一片灰白；
 * // 2) 高仰角（40°~60°）前顶/左右斜射柔光箱与顶部大天窗提供饱满的漫反射辐照度，
 * //    因白机反照率（0.68）约为黑机（0.0085）的 80 倍，白机瓷釉可保持通透亮白（sRGB ~220），同时黑机正面稳守深黑质感（sRGB ~25–38）。
 */
export function buildStudioEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  lightingPreset: 'studio' | 'warm' = 'studio',
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const isWarm = lightingPreset === 'warm';
  const envScene = new THREE.Scene();
  // Why: 保留微弱暗灰穹顶底噪（0.05..0.06），既避免 1.0 Clearcoat 黑色机身反射灰雾，又保留黑漆微弱质感而非死黑。
  envScene.background = new THREE.Color().setRGB(
    isWarm ? 0.062 : 0.05,
    isWarm ? 0.054 : 0.055,
    isWarm ? 0.044 : 0.066,
    THREE.LinearSRGBColorSpace,
  );

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const panels: Array<{
    pos: [number, number, number];
    look: [number, number, number];
    scale: [number, number, number];
    color: number;
    hdrBoost: number;
  }> = [
    // 顶部大面积自然柔光天窗（提亮白机漫反射与机身顶缘高光，完全避开垂直正面镜面反射锥）
    {
      pos: [0.0, 3.5, 0.2],
      look: [0, 0, 0],
      scale: [4.6, 3.2, 1],
      color: isWarm ? 0xfff4e6 : 0xffffff,
      hdrBoost: 3.35,
    },
    // 前上方高仰角柔光漫射带（仰角 ~52°，为白机正面瓷釉提供充沛漫反射，同时高于黑机正面平视/微俯镜面反射带）
    {
      pos: [-0.55, 2.95, 2.2],
      look: [0, 0, 0],
      scale: [4.0, 2.2, 1],
      color: isWarm ? 0xfff2e0 : 0xfffefd,
      hdrBoost: 3.75,
    },
    // 左前高仰角主塑造柔光箱（45° 侧上方，塑造白机层次与黑机金属/键帽棱角高光）
    {
      pos: [-2.55, 2.85, 1.65],
      look: [0, 0, 0],
      scale: [2.7, 2.1, 1],
      color: isWarm ? 0xffe9d2 : 0xfffcf9,
      hdrBoost: 3.55,
    },
    // 右前高仰角柔和补光板（抬高仰角避开 3/4 视角正面镜面反射，保留白机右侧通透感）
    {
      pos: [2.65, 2.65, 1.65],
      look: [0, 0, 0],
      scale: [2.7, 2.1, 1],
      color: isWarm ? 0xffefdc : 0xf4f8ff,
      hdrBoost: 3.05,
    },
    // 右后侧强轮廓光板（勾勒金属中框与机身右侧弧面）
    {
      pos: [2.5, 2.2, -2.4],
      look: [0, 0, 0],
      scale: [2.1, 3.1, 1],
      color: isWarm ? 0xffe2c0 : 0xfbfdff,
      hdrBoost: 3.45,
    },
    // 左后侧轮廓光板（平衡左侧金属中框与背壳边缘层次）
    {
      pos: [-2.6, 1.9, -2.3],
      look: [0, 0, 0],
      scale: [2.3, 2.9, 1],
      color: isWarm ? 0xffe7cd : 0xf4f8ff,
      hdrBoost: 2.75,
    },
    // 地面克制漫反射弹射板（轻托底部接口与下沿弧面，防止向上泛白抬灰）
    {
      pos: [0.0, -3.1, 0.2],
      look: [0, 0, 0],
      scale: [4.4, 4.4, 1],
      color: isWarm ? 0xf0e6da : 0xedf1f7,
      hdrBoost: 0.72,
    },
    // 相机平视反射带负补光旗板（精准覆盖垂直正面镜面反射区 y ≈ -0.35，守住黑机漆面深邃黑位且不遮挡高仰角白机漫反射）
    {
      pos: [0.0, -0.35, 3.2],
      look: [0, 0, 0],
      scale: [4.6, 1.9, 1],
      color: isWarm ? 0x2a241e : 0x222730,
      hdrBoost: 0.48,
    },
    // 两侧细长负补光旗板（为金属倒角与键槽保留锐利明暗层次）
    {
      pos: [3.4, 0.25, 0.5],
      look: [0, 0, 0],
      scale: [0.85, 2.6, 1],
      color: isWarm ? 0x2a241e : 0x1f242d,
      hdrBoost: 0.22,
    },
    {
      pos: [-3.4, 0.25, 0.5],
      look: [0, 0, 0],
      scale: [0.85, 2.6, 1],
      color: isWarm ? 0x2a241e : 0x1f242d,
      hdrBoost: 0.22,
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
