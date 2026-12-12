import * as THREE from 'three';

/**
 * 构造高级柔和白色自然光摄影棚 HDR 环境贴图（`PMREMGenerator` 传入 `sigma = 0` 保留柔光箱过渡边缘）。
 * // Why: 采用明亮通透的白色自然光穹顶 + 大面积柔光天窗/侧窗灯箱 + 白色无影棚地面漫反射弹射光 +
 * // 两侧细长负补光旗板，使白机瓷釉白润通透、金属边框与水晶键帽兼具高级立体高光反差。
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
    isWarm ? 0.58 : 0.56,
    isWarm ? 0.535 : 0.575,
    isWarm ? 0.475 : 0.6,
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
    // 顶部超大自然漫反射天窗（柔和包裹机身顶缘与弧面）
    {
      pos: [0.0, 3.2, 0.3],
      look: [0, 0, 0],
      scale: [5.2, 4.0, 1],
      color: isWarm ? 0xfff6ea : 0xffffff,
      hdrBoost: 2.55,
    },
    // 左前方大面积自然窗柔光箱（主塑造光）
    {
      pos: [-2.6, 2.4, 2.0],
      look: [0, 0, 0],
      scale: [3.6, 3.2, 1],
      color: isWarm ? 0xffeedb : 0xfffefd,
      hdrBoost: 2.85,
    },
    // 右前方大面积柔和补光板（提供均衡通透的自然漫反射）
    {
      pos: [2.8, 2.0, 2.1],
      look: [0, 0, 0],
      scale: [3.8, 3.2, 1],
      color: isWarm ? 0xfff2e3 : 0xf9fbff,
      hdrBoost: 2.3,
    },
    // 前上方高仰角柔光漫射带（提亮正面瓷釉与水晶键帽弧面）
    {
      pos: [-1.2, 2.9, 2.5],
      look: [0, 0, 0],
      scale: [3.0, 2.0, 1],
      color: isWarm ? 0xfff3e4 : 0xffffff,
      hdrBoost: 2.2,
    },
    // 右后侧柔和轮廓光板（勾勒金属中框与机身侧缘）
    {
      pos: [2.6, 2.2, -2.5],
      look: [0, 0, 0],
      scale: [2.6, 3.4, 1],
      color: isWarm ? 0xffe8cd : 0xfcfdff,
      hdrBoost: 2.75,
    },
    // 左后侧柔和轮廓光板
    {
      pos: [-2.7, 2.0, -2.4],
      look: [0, 0, 0],
      scale: [2.6, 3.2, 1],
      color: isWarm ? 0xffebd4 : 0xf7faff,
      hdrBoost: 2.45,
    },
    // 地面白色反光弹射板（模拟高明度白色无影棚地面向上的自然补光）
    {
      pos: [0.0, -2.8, 0.3],
      look: [0, 0, 0],
      scale: [5.5, 5.5, 1],
      color: isWarm ? 0xf5ece0 : 0xf4f6f9,
      hdrBoost: 1.4,
    },
    // 两侧细长负补光旗板（高端商业产品棚拍手法：在高调白棚中为金属倒角与键槽保留锐利明暗层次）
    {
      pos: [3.4, 0.2, 0.6],
      look: [0, 0, 0],
      scale: [0.85, 2.8, 1],
      color: isWarm ? 0x4d453d : 0x3a404a,
      hdrBoost: 0.22,
    },
    {
      pos: [-3.4, 0.2, 0.6],
      look: [0, 0, 0],
      scale: [0.85, 2.8, 1],
      color: isWarm ? 0x4d453d : 0x3a404a,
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
