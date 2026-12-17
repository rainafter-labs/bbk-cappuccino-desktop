import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { calibrateI518Materials, LcdTextureController } from '@/index';

describe('i518 摄像头多层光学玻璃与传感器材质校准', () => {
  it('assigns ordered Fresnel optical glass shaders and disables shadow/GTAO artifacts on camera optics', () => {
    const root = new THREE.Group();
    const geom = new THREE.PlaneGeometry(1, 1);

    const makeMesh = (nodeName: string, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = nodeName;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };

    const cover = makeMesh(
      'i518_White_CamLensGlass_Cover',
      new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_CamCoverGlass' }),
    );
    const front = makeMesh(
      'i518_White_CamLensGlass_Front',
      new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_LensGlass' }),
    );
    const middle = makeMesh(
      'i518_White_CamLensGlass_Middle',
      new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_MiddleLensGlass' }),
    );
    const rear = makeMesh(
      'i518_White_CamLensGlass_Rear',
      new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_RearLensGlass' }),
    );
    const aperture = makeMesh(
      'i518_White_CamApertureStop',
      new THREE.MeshStandardMaterial({ name: 'M_i518_White_CavityBlack' }),
    );
    const filterMat = new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_CamIRFilter', transmission: 0.18 });
    const filter = makeMesh('i518_White_CamIRFilter', filterMat);
    const sensorMat = new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_Sensor', iridescence: 0.42 });
    const sensor = makeMesh('i518_White_CamSensor', sensorMat);
    const darkCollar = makeMesh(
      'i518_White_CamOuterDarkCollar',
      new THREE.MeshStandardMaterial({ name: 'M_i518_White_DarkGloss' }),
    );
    const innerMetalRing = makeMesh(
      'i518_White_CamInnerMetalRing',
      new THREE.MeshStandardMaterial({ name: 'M_i518_White_CamBezel' }),
    );
    const backCover = makeMesh(
      'i518_White_BackCover',
      new THREE.MeshStandardMaterial({ name: 'M_i518_White_BackGraphic' }),
    );
    const acousticMat = new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_AcousticMesh' });
    const acoustic = makeMesh('i518_White_BackSpeakerMesh', acousticMat);

    const lcdCtrl = new LcdTextureController(false);
    const mockRenderer = {
      capabilities: { getMaxAnisotropy: () => 8 },
      transmissionResolutionScale: 1,
    } as unknown as THREE.WebGLRenderer;

    calibrateI518Materials(root, mockRenderer, lcdCtrl.texture, 'high');

    // 越深的镜片对下层衰减越强，且必须先绘制。
    const layers = [rear, middle, front, cover];
    for (let index = 1; index < layers.length; index++) {
      const previous = layers[index - 1]!;
      const current = layers[index]!;
      expect(previous.renderOrder).toBeLessThan(current.renderOrder);
      expect((previous.material as THREE.Material).opacity).toBeGreaterThan(
        (current.material as THREE.Material).opacity,
      );
    }
    for (const glass of layers) {
      const mat = glass.material as THREE.MeshPhysicalMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.depthWrite).toBe(false);
      expect(mat.blending).toBe(THREE.CustomBlending);
      expect(glass.castShadow).toBe(false);
      expect(glass.receiveShadow).toBe(false);
      expect(glass.userData.bbkExcludeFromGtao).toBe(true);
    }
    expect((cover.material as THREE.Material).name).toBe('M_i518_CamGlass_cover');
    expect((front.material as THREE.Material).name).toBe('M_i518_CamGlass_front');
    expect((middle.material as THREE.Material).name).toBe('M_i518_CamGlass_middle');
    expect((rear.material as THREE.Material).name).toBe('M_i518_CamGlass_rear');

    // 光阑、过渡圈和深腔部件不接收锯齿阴影，滤光片遮住传感器。
    expect(aperture.castShadow).toBe(false);
    expect(aperture.receiveShadow).toBe(false);
    expect(darkCollar.castShadow).toBe(false);
    expect(darkCollar.receiveShadow).toBe(false);
    expect(innerMetalRing.castShadow).toBe(false);
    expect(innerMetalRing.receiveShadow).toBe(false);
    expect(sensor.castShadow).toBe(false);
    expect(sensor.receiveShadow).toBe(false);
    expect(sensorMat.iridescence).toBe(0);
    expect(sensorMat.envMapIntensity).toBeLessThan(1);
    expect(filterMat.transmission).toBe(0);
    expect(filter.castShadow).toBe(false);
    expect(filter.receiveShadow).toBe(false);

    // 一体成型背盖保持正常阴影投射与接收；防尘网保持深黑非金属哑光微绒
    expect(backCover.castShadow).toBe(true);
    expect(backCover.receiveShadow).toBe(true);
    expect(acoustic.castShadow).toBe(true);
    expect(acousticMat.metalness).toBe(0);
    expect(acousticMat.roughness).toBeGreaterThanOrEqual(0.88);
    expect(acousticMat.sheen).toBeCloseTo(0.22, 2);
    expect(acousticMat.sheenColor.r).toBeLessThan(0.1);

    lcdCtrl.dispose();
    geom.dispose();
  });
});
