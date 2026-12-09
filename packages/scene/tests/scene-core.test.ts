import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import {
  areRenderOptionsEqual,
  buildKeyHintItems,
  calibrateI518Materials,
  DPAD_HINT_RING_RADIUS_METERS,
  evaluateTimeLighting,
  getDefaultRenderOptions,
  hasOffscreenPostPipeline,
  installSmoothPcfShadowPatch,
  KEY_PRESS_DEPTH_METERS,
  KEY_PRESS_TILT_RAD,
  KEY_SINGLE_PRESS_TILT_RAD,
  LCD_HEIGHT,
  LCD_WIDTH,
  LcdTextureController,
  resolveEffectiveDpr,
  resolveSemanticKeyFromHit,
  sceneModeToPersistedCameraMode,
  sceneStateMachine,
  stepKeyAnimations,
  TIME_OF_DAY_PRESETS,
  type KeyTarget,
} from '@/index';

function makeDummyKeyTarget(keyId: KeyTarget['keyId'], mode?: 'angular' | 'rocker_v', map?: string[]): KeyTarget {
  const capObj = new THREE.Object3D();
  const baseObj = new THREE.Object3D();
  return {
    keyId,
    capObj,
    baseObj,
    restCapPos: capObj.position.clone(),
    restBasePos: baseObj.position.clone(),
    restCapRot: capObj.rotation.clone(),
    restBaseRot: baseObj.rotation.clone(),
    hintLocalPos: new THREE.Vector3(0, 0, 0),
    mode,
    map,
  };
}

describe('@bbk-cappuccino/scene core interaction & LCD texture', () => {
  it('resolves DPAD angular quadrants, SOFTKEY vertical rockers, and direct numeric keys', () => {
    const dpad = makeDummyKeyTarget('DPAD', 'angular', ['RIGHT', 'UP', 'LEFT', 'DOWN']);
    expect(resolveSemanticKeyFromHit(dpad, dpad.capObj, new THREE.Vector3(0.01, 0, 0))).toBe('RIGHT');
    expect(resolveSemanticKeyFromHit(dpad, dpad.capObj, new THREE.Vector3(0, 0.01, 0))).toBe('UP');
    expect(resolveSemanticKeyFromHit(dpad, dpad.capObj, new THREE.Vector3(-0.01, 0, 0))).toBe('LEFT');
    expect(resolveSemanticKeyFromHit(dpad, dpad.capObj, new THREE.Vector3(0, -0.01, 0))).toBe('DOWN');

    const softL = makeDummyKeyTarget('SOFTKEY_L', 'rocker_v', ['LSK', 'SEND']);
    expect(resolveSemanticKeyFromHit(softL, softL.capObj, new THREE.Vector3(0, 0.004, 0))).toBe('LSK');
    expect(resolveSemanticKeyFromHit(softL, softL.capObj, new THREE.Vector3(0, -0.004, 0))).toBe('SEND');

    const key5 = makeDummyKeyTarget('5');
    expect(resolveSemanticKeyFromHit(key5, key5.capObj, new THREE.Vector3(0, 0, 0))).toBe('5');
  });

  it('animates key depression to calibrated 0.21 mm depth, tilts single keys subtly, and converges back to rest pose', () => {
    const dpad = makeDummyKeyTarget('DPAD', 'angular', ['RIGHT', 'UP', 'LEFT', 'DOWN']);
    const key5 = makeDummyKeyTarget('5');
    const pressedPtr = new Map<number, { semanticKey: string; keyId: KeyTarget['keyId'] }>();
    const active = new Set<string>(['UP', '5']);

    const moved = stepKeyAnimations([dpad, key5], pressedPtr, active);
    expect(moved).toBe(true);
    expect(dpad.capObj.position.z).toBeLessThan(0);
    expect(dpad.capObj.rotation.x).toBeLessThan(0);
    expect(key5.capObj.position.z).toBeLessThan(0);
    expect(key5.capObj.rotation.x).toBeGreaterThan(0);

    for (let i = 0; i < 40; i++) {
      stepKeyAnimations([dpad, key5], pressedPtr, active);
    }
    expect(dpad.capObj.position.z).toBeCloseTo(-KEY_PRESS_DEPTH_METERS, 5);
    expect(dpad.capObj.rotation.x).toBeCloseTo(-KEY_PRESS_TILT_RAD, 4);
    expect(key5.capObj.position.z).toBeCloseTo(-KEY_PRESS_DEPTH_METERS, 5);
    expect(key5.capObj.rotation.x).toBeCloseTo(KEY_SINGLE_PRESS_TILT_RAD, 4);

    active.clear();
    for (let i = 0; i < 40; i++) {
      stepKeyAnimations([dpad, key5], pressedPtr, active);
    }
    expect(Math.abs(dpad.capObj.position.z)).toBeLessThan(5e-6);
    expect(Math.abs(dpad.capObj.rotation.x)).toBeLessThan(1e-4);
    expect(Math.abs(key5.capObj.position.z)).toBeLessThan(5e-6);
    expect(Math.abs(key5.capObj.rotation.x)).toBeLessThan(1e-4);
  });

  it('updates full-frame and ROI RGB24 buffers safely and resets to standby on power off', () => {
    const ctrl = new LcdTextureController(false);
    const full = new Uint8Array(LCD_WIDTH * LCD_HEIGHT * 3);
    full[0] = 200;
    full[1] = 100;
    full[2] = 50;
    expect(ctrl.updateRgb24Frame(full, LCD_WIDTH, LCD_HEIGHT)).toBe(true);
    expect(ctrl.rgbaBuffer[0]).toBe(200);
    expect(ctrl.rgbaBuffer[1]).toBe(100);
    expect(ctrl.rgbaBuffer[2]).toBe(50);
    expect(ctrl.rgbaBuffer[3]).toBe(255);

    // 局部 ROI 更新 (10, 20) 处 2x2 像素
    const roi = new Uint8Array(2 * 2 * 3).fill(177);
    expect(ctrl.updateRgb24Frame(roi, 2, 2, 10, 20)).toBe(true);
    const offset = (20 * LCD_WIDTH + 10) * 4;
    expect(ctrl.rgbaBuffer[offset]).toBe(177);

    // 越界或长度非法时必须拒绝且不污染原缓冲
    expect(ctrl.updateRgb24Frame(roi, 2, 2, 239, 20)).toBe(false);
    expect(ctrl.updateRgb24Frame(new Uint8Array(5), 2, 2, 0, 0)).toBe(false);

    ctrl.clearToStandby();
    expect(ctrl.rgbaBuffer[0]).toBe(8);
    expect(ctrl.rgbaBuffer[offset]).toBe(8);
    ctrl.dispose();
  });

  it('derives independent render options presets and clamps effective DPR', () => {
    const low = getDefaultRenderOptions('low');
    const high = getDefaultRenderOptions('high');
    const ultra = getDefaultRenderOptions('ultra');

    expect(low).toEqual({
      hdrOffscreen: false,
      msaa: false,
      gtao: false,
      smaa: false,
      agxOutput: true,
      bloom: false,
      supersample: '1x',
    });
    expect(high.hdrOffscreen && high.msaa && high.gtao && high.smaa && high.bloom).toBe(true);
    expect(ultra.supersample).toBe('1.5x');
    expect(areRenderOptionsEqual(high, { ...high })).toBe(true);
    expect(areRenderOptionsEqual(high, ultra)).toBe(false);

    expect(hasOffscreenPostPipeline(low)).toBe(false);
    expect(hasOffscreenPostPipeline({ ...low, bloom: true })).toBe(true);
    expect(hasOffscreenPostPipeline({ ...low, gtao: true })).toBe(true);

    expect(resolveEffectiveDpr('high', '1x', 2)).toBe(1);
    expect(resolveEffectiveDpr('low', '1.25x', 1)).toBe(1.25);
    expect(resolveEffectiveDpr('low', '1.5x', 1)).toBe(1.5);
    expect(resolveEffectiveDpr('ultra', 'auto', 1)).toBe(1.5);
    expect(resolveEffectiveDpr('ultra', 'auto', 3)).toBe(2);
  });

  it('splits DPAD key hint into four radial arrows clear of central Enter OK hint', () => {
    const dpad = makeDummyKeyTarget('DPAD', 'angular', ['RIGHT', 'UP', 'LEFT', 'DOWN']);
    const ok = makeDummyKeyTarget('OK');
    dpad.hintLocalPos.set(0, 0.03695, 0.0068);
    ok.hintLocalPos.set(0, 0.03695, 0.00695);

    const items = buildKeyHintItems([dpad, ok]);
    const byId = new Map(items.map((item) => [item.id, item]));

    expect(byId.has('DPAD')).toBe(false);
    expect(byId.get('OK')?.label).toBe('Enter');
    expect(byId.get('DPAD_UP')?.label).toBe('↑');
    expect(byId.get('DPAD_DOWN')?.label).toBe('↓');
    expect(byId.get('DPAD_LEFT')?.label).toBe('←');
    expect(byId.get('DPAD_RIGHT')?.label).toBe('→');

    const okPos = byId.get('OK')!.position;
    expect(byId.get('DPAD_UP')!.position[1] - okPos[1]).toBeCloseTo(DPAD_HINT_RING_RADIUS_METERS, 5);
    expect(okPos[1] - byId.get('DPAD_DOWN')!.position[1]).toBeCloseTo(DPAD_HINT_RING_RADIUS_METERS, 5);
    expect(okPos[0] - byId.get('DPAD_LEFT')!.position[0]).toBeCloseTo(DPAD_HINT_RING_RADIUS_METERS, 5);
    expect(byId.get('DPAD_RIGHT')!.position[0] - okPos[0]).toBeCloseTo(DPAD_HINT_RING_RADIUS_METERS, 5);
  });
});

describe('16 点 Vogel Disk PCF 软影着色器补丁', () => {
  it('installSmoothPcfShadowPatch 应将 5 点 PCF 幂等替换为 16 点循环采样', () => {
    installSmoothPcfShadowPatch();
    const first = THREE.ShaderChunk.shadowmap_pars_fragment;
    expect(first).toContain('vogelDiskSample( pcfIdx, 16, phi )');
    expect(first).toContain('shadow = pcfSum * 0.0625;');
    expect(first).not.toContain('vogelDiskSample( 0, 5, phi )');

    installSmoothPcfShadowPatch();
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).toBe(first);
  });
});

describe('2009 书桌时序光照与场景状态机', () => {
  it('evaluates smooth normalized lightmap weights, sunbeam windows, and exterior night factor', () => {
    const afternoon = evaluateTimeLighting(TIME_OF_DAY_PRESETS.afternoon, false);
    expect(afternoon.lightmapWeights.day).toBeGreaterThan(0.85);
    expect(afternoon.sunbeamOpacity).toBeGreaterThan(0.8);
    expect(afternoon.exteriorNightFactor).toBe(0);
    expect(afternoon.lampIntensity).toBe(0);

    const dusk = evaluateTimeLighting(TIME_OF_DAY_PRESETS.dusk, true);
    const weightSumDusk = dusk.lightmapWeights.day + dusk.lightmapWeights.dusk + dusk.lightmapWeights.night;
    expect(weightSumDusk).toBeCloseTo(1, 5);
    expect(dusk.lightmapWeights.dusk).toBeGreaterThan(0.4);
    expect(dusk.lampIntensity).toBeGreaterThan(2);

    const night = evaluateTimeLighting(TIME_OF_DAY_PRESETS.night, true);
    expect(night.lightmapWeights.night).toBeGreaterThan(0.95);
    expect(night.exteriorNightFactor).toBe(1);
    expect(night.sunbeamOpacity).toBe(0);
    expect(night.screenSpillFactor).toBeGreaterThan(0.85);
    expect(night.lampIntensity).toBeGreaterThan(4.5);
  });

  it('transitions cleanly across all 7 scene states via XState sceneStateMachine', () => {
    const actor = createActor(sceneStateMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('desk');

    actor.send({ type: 'SYNC_MODE', mode: 'onboarding' });
    expect(actor.getSnapshot().value).toBe('onboarding');

    actor.send({ type: 'COMPLETE_ONBOARDING' });
    expect(actor.getSnapshot().value).toBe('desk');

    actor.send({ type: 'PICK_UP_PHONE' });
    expect(actor.getSnapshot().value).toBe('use');
    expect(sceneModeToPersistedCameraMode('use')).toBe('use');

    actor.send({ type: 'TOGGLE_CAMERA' });
    expect(actor.getSnapshot().value).toBe('inspect');

    actor.send({ type: 'OPEN_PANEL', tab: 'scene' });
    expect(actor.getSnapshot().value).toBe('panel');
    expect(actor.getSnapshot().context.activePanelTab).toBe('scene');
    expect(sceneModeToPersistedCameraMode('panel')).toBe('desk');

    actor.send({ type: 'OPEN_FORM2D', section: 'keymap' });
    expect(actor.getSnapshot().value).toBe('form2d');
    expect(actor.getSnapshot().context.activeFormSection).toBe('keymap');

    actor.send({ type: 'CLOSE_FORM2D' });
    expect(actor.getSnapshot().value).toBe('panel');

    actor.send({ type: 'SET_CLASSIC_2D' });
    expect(actor.getSnapshot().value).toBe('classic2d');
    expect(sceneModeToPersistedCameraMode('classic2d')).toBe('classic2d');

    actor.send({ type: 'EXIT_CLASSIC_2D', target: 'desk' });
    expect(actor.getSnapshot().value).toBe('desk');
    actor.stop();
  });
});

describe('i518 屏幕与非全贴合黑色内腔材质校准', () => {
  it('keeps matte black ScreenBezel on ScreenInnerBezel instead of binding LCD texture', () => {
    const root = new THREE.Group();
    const geom = new THREE.PlaneGeometry(1, 1);

    const makeMesh = (nodeName: string, matName: string, color: number) => {
      const mat = new THREE.MeshStandardMaterial({ name: matName, color });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = nodeName;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      root.add(mesh);
      return { mesh, mat };
    };

    const whiteScreen = makeMesh('i518_White_ScreenLCD', 'M_i518_White_Screen', 0xffffff);
    const whiteBezel = makeMesh('i518_White_ScreenInnerBezel', 'M_i518_White_ScreenBezel', 0x030304);
    const blackScreen = makeMesh('i518_Black_ScreenLCD', 'M_i518_Black_Screen', 0xffffff);
    const blackBezel = makeMesh('i518_Black_ScreenInnerBezel', 'M_i518_Black_ScreenBezel', 0x030304);
    const frontGlass = makeMesh('i518_White_FrontGlass', 'M_i518_White_FrontGlass', 0xffffff);

    const lcdCtrl = new LcdTextureController(false);
    const mockRenderer = {
      capabilities: { getMaxAnisotropy: () => 8 },
      transmissionResolutionScale: 1,
    } as unknown as THREE.WebGLRenderer;

    const handle = calibrateI518Materials(root, mockRenderer, lcdCtrl.texture, 'high');

    expect(handle.screenMaterials).toHaveLength(2);
    expect(whiteScreen.mesh.material).not.toBe(whiteScreen.mat);
    expect(blackScreen.mesh.material).not.toBe(blackScreen.mat);
    expect((whiteScreen.mesh.material as THREE.MeshStandardMaterial).map).toBe(lcdCtrl.texture);
    expect((blackScreen.mesh.material as THREE.MeshStandardMaterial).map).toBe(lcdCtrl.texture);

    expect(whiteBezel.mesh.material).toBe(whiteBezel.mat);
    expect(blackBezel.mesh.material).toBe(blackBezel.mat);
    expect(whiteBezel.mat.map).toBeNull();
    expect(blackBezel.mat.map).toBeNull();
    expect(whiteBezel.mesh.castShadow).toBe(false);
    expect(whiteBezel.mesh.receiveShadow).toBe(true);
    expect(blackBezel.mesh.castShadow).toBe(false);
    expect(blackBezel.mesh.receiveShadow).toBe(true);

    expect((frontGlass.mesh.material as THREE.Material).name).toBe('M_i518_FrontGlass_Fresnel');
    expect(frontGlass.mesh.castShadow).toBe(false);
    expect(frontGlass.mesh.receiveShadow).toBe(false);

    lcdCtrl.dispose();
    geom.dispose();
  });
});
