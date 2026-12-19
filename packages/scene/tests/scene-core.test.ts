import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createActor } from 'xstate';
import { I518_REQUIRED_KEY_IDS, type I518ManifestV1 } from '@bbk-cappuccino/device-i518';
import {
  areRenderOptionsEqual,
  buildKeyHintItems,
  buildStudioEnvironmentMap,
  calibrateI518Materials,
  DPAD_HINT_RING_RADIUS_METERS,
  getDefaultRenderOptions,
  getSceneCoordinator,
  getStudioBackdropPalette,
  hasOffscreenPostPipeline,
  hideUnpreparedPhoneRoot,
  initializePhoneModelInScene,
  installSmoothPcfShadowPatch,
  isObjectEffectivelyVisible,
  isRayFromPhoneFront,
  KEY_PRESS_DEPTH_METERS,
  KEY_PRESS_TILT_RAD,
  KEY_SINGLE_PRESS_TILT_RAD,
  LCD_HEIGHT,
  LCD_WIDTH,
  LcdTextureController,
  projectObjectScissorRect,
  renderLcdFastPathWithStencil,
  resolveEffectiveDpr,
  resolveSemanticKeyFromHit,
  resolveVisibleKeyTarget,
  sceneModeToPersistedCameraMode,
  sceneStateMachine,
  stepKeyAnimations,
  SustainedLowFpsDetector,
  syncPhoneVariantInScene,
  type KeyTarget,
} from '@/index';
import { FpsMetricsTracker } from '@/metrics/fpsTracker';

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

  it('blocks keypad hits occluded by back cover/shell or cast from behind the phone', () => {
    const phoneRoot = new THREE.Group();
    const backCover = new THREE.Mesh();
    backCover.name = 'i518_White_BackCover';
    const key5 = makeDummyKeyTarget('5');
    phoneRoot.add(backCover, key5.capObj, key5.baseObj);
    phoneRoot.updateMatrixWorld(true);

    const targets = {
      byMesh: new Map<THREE.Object3D, KeyTarget>([
        [key5.capObj, key5],
        [key5.baseObj, key5],
      ]),
      list: [key5],
    };

    const frontRayDir = new THREE.Vector3(0, 0, -1);
    const backRayDir = new THREE.Vector3(0, 0, 1);

    // 1. 正面直接命中按键且无更近遮挡物 -> 允许触发
    expect(isRayFromPhoneFront(phoneRoot, frontRayDir)).toBe(true);
    expect(resolveVisibleKeyTarget(targets, key5.capObj, phoneRoot, frontRayDir, [{ object: key5.capObj }])).toBe(key5);

    // 2. 背面点击：先命中后盖再穿透到按键 -> 无论回调哪个交点均必须拦截
    expect(isRayFromPhoneFront(phoneRoot, backRayDir)).toBe(false);
    const backIntersections = [{ object: backCover }, { object: key5.baseObj }, { object: key5.capObj }];
    expect(resolveVisibleKeyTarget(targets, backCover, phoneRoot, backRayDir, backIntersections)).toBeNull();
    expect(resolveVisibleKeyTarget(targets, key5.baseObj, phoneRoot, backRayDir, backIntersections)).toBeNull();
    expect(resolveVisibleKeyTarget(targets, key5.capObj, phoneRoot, backRayDir, [{ object: key5.capObj }])).toBeNull();

    // 3. 即使正面射线先被非按键壳体遮挡（例如前框），也不得穿透命中后方按键
    expect(
      resolveVisibleKeyTarget(targets, key5.capObj, phoneRoot, frontRayDir, [
        { object: backCover },
        { object: key5.capObj },
      ]),
    ).toBeNull();

    // 4. 忽略隐藏变体子树（如隐藏的 Root_BBK_i518_Black 先于可见白机按键命中）与合批隐藏网格
    const hiddenBlackRoot = new THREE.Group();
    hiddenBlackRoot.visible = false;
    const hiddenBlackKey5 = new THREE.Mesh();
    hiddenBlackKey5.name = 'i518_Black_Key_5_CrystalCap';
    hiddenBlackRoot.add(hiddenBlackKey5);
    phoneRoot.add(hiddenBlackRoot);
    phoneRoot.updateMatrixWorld(true);

    expect(isObjectEffectivelyVisible(hiddenBlackKey5)).toBe(false);
    expect(isObjectEffectivelyVisible(key5.capObj)).toBe(true);
    expect(
      resolveVisibleKeyTarget(targets, hiddenBlackKey5, phoneRoot, frontRayDir, [
        { object: hiddenBlackKey5 },
        { object: key5.capObj },
      ]),
    ).toBeNull();
    expect(
      resolveVisibleKeyTarget(targets, key5.capObj, phoneRoot, frontRayDir, [
        { object: hiddenBlackKey5 },
        { object: key5.capObj },
      ]),
    ).toBe(key5);

    // 5. 机身绕 Y 轴旋转 180° 后，正面法线翻转至 -Z，此时 +Z 方向射线才算正面射入
    phoneRoot.rotation.y = Math.PI;
    phoneRoot.updateMatrixWorld(true);
    expect(isRayFromPhoneFront(phoneRoot, backRayDir)).toBe(true);
    expect(isRayFromPhoneFront(phoneRoot, frontRayDir)).toBe(false);
    expect(resolveVisibleKeyTarget(targets, key5.capObj, phoneRoot, backRayDir, [{ object: key5.capObj }])).toBe(key5);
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
    expect(high.hdrOffscreen && high.msaa && high.gtao && high.bloom).toBe(true);
    expect(high.smaa).toBe(false);
    expect(ultra.smaa).toBe(false);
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

describe('8 点 Vogel Disk PCF 软影着色器补丁', () => {
  it('installSmoothPcfShadowPatch 应将 5 点 PCF 幂等替换为 8 点循环采样', () => {
    installSmoothPcfShadowPatch();
    const first = THREE.ShaderChunk.shadowmap_pars_fragment;
    expect(first).toContain('vogelDiskSample( pcfIdx, 8, phi )');
    expect(first).toContain('shadow = pcfSum * 0.125;');
    expect(first).not.toContain('vogelDiskSample( 0, 5, phi )');

    installSmoothPcfShadowPatch();
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).toBe(first);
  });
});

describe('渲染脏状态协调器与视锥包围盒 Scissor 裁剪', () => {
  it('separates stage/shadow dirty flags from LCD-only updates and projects tight screen scissor rect', () => {
    const scene = new THREE.Scene();
    const coord = getSceneCoordinator(scene);
    const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.004, 32);
    cam.position.set(0, 0.0725, 0.258);
    cam.lookAt(0, 0.0725, 0);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    expect(coord.syncCameraMotion(cam)).toBe(true);
    coord.stageDirty = false;
    coord.shadowDirty = false;
    coord.stageCacheValid = true;

    // 相机静止且仅 LCD 更新时不得弄脏舞台与阴影
    expect(coord.syncCameraMotion(cam)).toBe(false);
    coord.markLcdDirty();
    expect(coord.stageDirty).toBe(false);
    expect(coord.shadowDirty).toBe(false);
    expect(coord.stageCacheValid).toBe(true);

    // 投影手机尺寸包围盒应远小于全屏面积
    const phoneBox = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.015), new THREE.MeshBasicMaterial());
    phoneBox.position.set(0, 0.0725, 0);
    phoneBox.updateMatrixWorld(true);
    const rect = projectObjectScissorRect(phoneBox, cam, 1280, 720, 8);
    expect(rect).not.toBeNull();
    const areaRatio = (rect!.width * rect!.height) / (1280 * 720);
    expect(areaRatio).toBeLessThan(0.35);

    // 按键按压调用 markStageDirty 不得清零 motionStableFrames，仅相机移动才清零
    coord.motionStableFrames = 3;
    coord.markStageDirty(false);
    expect(coord.stageDirty).toBe(true);
    expect(coord.motionStableFrames).toBe(3);

    cam.position.set(0.05, 0.0725, 0.258);
    cam.updateMatrixWorld(true);
    expect(coord.syncCameraMotion(cam)).toBe(true);
    expect(coord.motionStableFrames).toBe(0);

    phoneBox.geometry.dispose();
    (phoneBox.material as THREE.Material).dispose();
  });

  it('tracks sliding-window FPS and reports aggregated pipeline drawCalls/triangles instead of final 1/1 quad', () => {
    const tracker = new FpsMetricsTracker();
    const mockGl = {
      info: { render: { calls: 1, triangles: 1 } },
      getContext: () => ({
        RENDERER: 0x1f01,
        VENDOR: 0x1f00,
        VERSION: 0x1f02,
        getExtension: () => null,
        getParameter: (key: number) => (key === 0x1f01 ? 'MockGPU' : key === 0x1f00 ? 'MockVendor' : 'WebGL 2.0'),
      }),
    } as unknown as THREE.WebGLRenderer;

    const emitted: Array<{ avgFps: number; minFps: number; drawCalls: number; triangles: number }> = [];
    const onMetrics = (m: { avgFps: number; minFps: number; drawCalls: number; triangles: number }) => {
      emitted.push({ avgFps: m.avgFps, minFps: m.minFps, drawCalls: m.drawCalls, triangles: m.triangles });
    };

    // 先在 t=1000..1400 注入一帧极低帧（dt=400ms => 2.5 FPS）
    tracker.recordFrame(mockGl, onMetrics, false, { drawCalls: 42, triangles: 38500 }, 1000);
    tracker.recordFrame(mockGl, onMetrics, false, { drawCalls: 42, triangles: 38500 }, 1400);
    expect(emitted[emitted.length - 1]!.drawCalls).toBe(42);
    expect(emitted[emitted.length - 1]!.triangles).toBe(38500);
    expect(emitted[emitted.length - 1]!.minFps).toBeCloseTo(2.5, 1);

    // 3 秒后以稳定 60 FPS 渲染，2.5 秒滑动窗口应自动淘汰旧 2.5 FPS 极值
    for (let i = 0; i < 40; i++) {
      tracker.recordFrame(mockGl, onMetrics, false, { drawCalls: 36, triangles: 32000 }, 4500 + i * 16.67);
    }
    const latest = emitted[emitted.length - 1]!;
    expect(latest.avgFps).toBeGreaterThan(55);
    expect(latest.minFps).toBeGreaterThan(55);
    expect(latest.drawCalls).toBe(36);
    expect(latest.triangles).toBe(32000);
  });

  it('only emits performance warning when sustained active rendering stays below 30 FPS for 5 consecutive seconds', () => {
    const detector = new SustainedLowFpsDetector();

    // 1. 稳定 60 FPS 运行 7 秒：不触发预警
    let ts = 1000;
    for (let i = 0; i < 420; i++) {
      ts += 16.67;
      const res = detector.recordFrame(ts, true);
      expect(res?.degradedFps).toBeUndefined();
    }

    // 2. 静止态模拟器 LCD 局部快路径以 27 FPS 刷帧 10 秒（isContinuous3dRender=false）：绝不误报
    for (let i = 0; i < 270; i++) {
      ts += 37;
      const res = detector.recordFrame(ts, false);
      expect(res?.degradedFps).toBeUndefined();
    }

    // 3. 按需停顿间隙（每 900ms 来一帧）：绝不误报
    for (let i = 0; i < 15; i++) {
      ts += 900;
      const res = detector.recordFrame(ts, true);
      expect(res?.degradedFps).toBeUndefined();
    }

    // 4. 短时卡顿 3 秒（20 FPS = 50ms/帧）后切回静止快路径或恢复 45 FPS：不触发预警
    for (let i = 0; i < 62; i++) {
      ts += 50;
      const res = detector.recordFrame(ts, true);
      expect(res?.degradedFps).toBeUndefined();
    }
    expect(detector.recordFrame((ts += 37), false)).toBeNull();
    for (let i = 0; i < 50; i++) {
      ts += 22;
      const res = detector.recordFrame(ts, true);
      expect(res?.degradedFps).toBeUndefined();
    }

    // 5. 连续 5.5 秒维持 ~20 FPS（50ms/帧）持续完整 3D 渲染：精准触发一次预警
    let warnedFps: number | undefined;
    for (let i = 0; i < 115; i++) {
      ts += 50;
      const res = detector.recordFrame(ts, true);
      if (res?.degradedFps !== undefined) {
        warnedFps = res.degradedFps;
        break;
      }
    }
    expect(warnedFps).toBeDefined();
    expect(warnedFps!).toBeLessThan(30);
    expect(warnedFps!).toBeGreaterThanOrEqual(18);

    // 6. 极低帧率（~3 FPS = 330ms/帧）连续完整 3D 渲染 > 5 秒：同样可稳定检出
    let veryLowWarnedFps: number | undefined;
    for (let i = 0; i < 25; i++) {
      ts += 330;
      const res = detector.recordFrame(ts, true);
      if (res?.degradedFps !== undefined) {
        veryLowWarnedFps = res.degradedFps;
        break;
      }
    }
    expect(veryLowWarnedFps).toBeDefined();
    expect(veryLowWarnedFps!).toBeGreaterThanOrEqual(2);
    expect(veryLowWarnedFps!).toBeLessThanOrEqual(5);
  });

  it('masks FrontGlass to visible ScreenLCD pixels via Stencil two-pass and restores renderer/material states', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.004, 32);
    cam.position.set(0.08, 0.09, 0.22);
    cam.lookAt(0, 0.0773, 0);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const screenGeo = new THREE.PlaneGeometry(0.036, 0.048);
    const screenMat = new THREE.MeshStandardMaterial();
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(0, 0.0773, 0.00542);
    screenMesh.updateMatrixWorld(true);

    const glassGeo = new THREE.PlaneGeometry(0.048, 0.11);
    const glassMat = new THREE.MeshPhysicalMaterial({ transparent: true, depthWrite: false });
    const frontGlassMesh = new THREE.Mesh(glassGeo, glassMat);
    frontGlassMesh.position.set(0, 0.05662, 0.00659);
    frontGlassMesh.updateMatrixWorld(true);
    scene.add(screenMesh, frontGlassMesh);

    const passes: Array<{
      screenOnLayer: boolean;
      glassOnLayer: boolean;
      screenStencilWrite: boolean;
      screenStencilZPass: number;
      glassStencilWrite: boolean;
      glassStencilWriteMask: number;
      glassStencilFunc: number;
      glassStencilRef: number;
    }> = [];
    const calls: string[] = [];

    const mockGl = {
      autoClear: true,
      toneMapping: THREE.CustomToneMapping,
      shadowMap: { enabled: true },
      state: {
        buffers: {
          stencil: {
            setMask: (m: number) => calls.push(`stencilMask:${m}`),
            setClear: (v: number) => calls.push(`stencilClear:${v}`),
          },
        },
      },
      setRenderTarget: () => calls.push('setRenderTarget'),
      setScissor: () => calls.push('setScissor'),
      setScissorTest: (on: boolean) => calls.push(`scissor:${on}`),
      clear: (c: boolean, d: boolean, s: boolean) => calls.push(`clear:${c},${d},${s}`),
      render: () => {
        passes.push({
          screenOnLayer: screenMesh.layers.isEnabled(2),
          glassOnLayer: frontGlassMesh.layers.isEnabled(2),
          screenStencilWrite: screenMat.stencilWrite,
          screenStencilZPass: screenMat.stencilZPass,
          glassStencilWrite: glassMat.stencilWrite,
          glassStencilWriteMask: glassMat.stencilWriteMask,
          glassStencilFunc: glassMat.stencilFunc,
          glassStencilRef: glassMat.stencilRef,
        });
      },
    } as unknown as THREE.WebGLRenderer;

    const fakeTarget = {} as THREE.WebGLRenderTarget;
    const regions: Array<ReturnType<typeof projectObjectScissorRect>> = [];
    const ran = renderLcdFastPathWithStencil({
      gl: mockGl,
      scene,
      camera: cam,
      stageCacheTarget: fakeTarget,
      screenMesh,
      frontGlassMesh,
      physW: 1280,
      physH: 720,
      onRendered: (rect) => regions.push(rect),
    });

    expect(ran).toBe(true);
    expect(regions).toEqual([projectObjectScissorRect(screenMesh, cam, 1280, 720, 2)]);
    expect(calls).toContain('stencilMask:255');
    expect(calls).toContain('clear:false,false,true');
    expect(calls[calls.length - 1]).toBe('scissor:false');
    expect(passes).toHaveLength(2);
    // Pass 1：仅绘制 ScreenLCD 并写 stencil=1
    expect(passes[0]!.screenOnLayer).toBe(true);
    expect(passes[0]!.glassOnLayer).toBe(false);
    expect(passes[0]!.screenStencilWrite).toBe(true);
    expect(passes[0]!.screenStencilZPass).toBe(THREE.ReplaceStencilOp);
    // Pass 2：仅绘制 FrontGlass 且开启 Stencil 测试（stencilWrite=true + mask=0x00 + EqualStencilFunc）
    expect(passes[1]!.screenOnLayer).toBe(false);
    expect(passes[1]!.glassOnLayer).toBe(true);
    expect(passes[1]!.glassStencilWrite).toBe(true);
    expect(passes[1]!.glassStencilWriteMask).toBe(0x00);
    expect(passes[1]!.glassStencilFunc).toBe(THREE.EqualStencilFunc);
    expect(passes[1]!.glassStencilRef).toBe(1);

    // 退出后材质、layer 与渲染器状态必须完全恢复
    expect(screenMesh.layers.isEnabled(2)).toBe(false);
    expect(frontGlassMesh.layers.isEnabled(2)).toBe(false);
    expect(screenMat.stencilWrite).toBe(false);
    expect(glassMat.stencilWrite).toBe(false);
    expect(glassMat.stencilWriteMask).toBe(0xff);
    expect(glassMat.stencilFunc).toBe(THREE.AlwaysStencilFunc);
    expect(mockGl.autoClear).toBe(true);
    expect(mockGl.shadowMap.enabled).toBe(true);

    screenGeo.dispose();
    glassGeo.dispose();
    screenMat.dispose();
    glassMat.dispose();
  });
});

describe('高级棚拍场景状态机与 PMREM 导出', () => {
  it('exposes studio environment map builder and transitions cleanly across 3 scene states', () => {
    expect(typeof buildStudioEnvironmentMap).toBe('function');

    const actor = createActor(sceneStateMachine);
    actor.start();
    expect(actor.getSnapshot().value).toBe('use');

    actor.send({ type: 'SYNC_MODE', mode: 'onboarding' });
    expect(actor.getSnapshot().value).toBe('onboarding');

    actor.send({ type: 'COMPLETE_ONBOARDING' });
    expect(actor.getSnapshot().value).toBe('use');
    expect(sceneModeToPersistedCameraMode('use')).toBe('use');

    actor.send({ type: 'TOGGLE_CAMERA' });
    expect(actor.getSnapshot().value).toBe('inspect');
    expect(sceneModeToPersistedCameraMode('inspect')).toBe('inspect');

    actor.send({ type: 'ENTER_INSPECT', preset: 'back' });
    expect(actor.getSnapshot().value).toBe('inspect');
    expect(actor.getSnapshot().context.inspectPreset).toBe('back');

    actor.send({ type: 'TOGGLE_CAMERA' });
    expect(actor.getSnapshot().value).toBe('use');
    actor.stop();
  });
  it('exposes calibrated light and dark studio backdrop palettes with radial center-to-edge falloff', () => {
    const lightStudio = getStudioBackdropPalette('studio', 'light');
    const darkStudio = getStudioBackdropPalette('studio', 'dark');
    const darkWarm = getStudioBackdropPalette('warm', 'dark');

    expect(lightStudio.surroundCenter[0]).toBeGreaterThan(1.0);
    expect(darkStudio.surroundCenter[0]).toBeLessThan(0.15);
    expect(darkStudio.surroundCenter[0]).toBeGreaterThan(darkStudio.surroundEdge[0]);
    expect(darkStudio.floorPool[0]).toBeGreaterThan(darkStudio.floorOuter[0]);
    expect(darkWarm.surroundCenter[0]).toBeGreaterThan(darkWarm.surroundCenter[2]);
    expect(darkStudio.shadowOpacity).toBeGreaterThan(lightStudio.shadowOpacity);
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

function makeMinimalManifest(): I518ManifestV1 {
  const keys = Object.fromEntries(
    I518_REQUIRED_KEY_IDS.map((id) => [
      id,
      {
        node: `i518_{v}_Key_${id}_CrystalCap`,
        baseNode: `i518_{v}_Key_${id}_Base`,
      },
    ]),
  ) as I518ManifestV1['keys'];
  return {
    manifestVersion: 1,
    device: 'bbk-i518',
    assetVersion: '1.0.1',
    sourceCommit: 'test',
    blendSha256: 'test',
    coordinateSystem: {
      units: 'meters',
      up: '+Y',
      front: '+Z',
      anchorOutwardAxis: '+Z',
      scale: 1,
    },
    variants: {
      White: 'Root_BBK_i518_White',
      Black: 'Root_BBK_i518_Black',
    },
    keys,
    screen: {
      node: 'i518_{v}_ScreenLCD',
      material: 'M_i518_{v}_Screen',
      pixels: [240, 320],
      uvFlipY: false,
    },
    anchors: {
      usb: 'i518_{v}_Anchor_USB',
      jack: 'i518_{v}_Anchor_Jack',
      speaker: 'i518_{v}_Anchor_Speaker',
      earpiece: 'i518_{v}_Anchor_Earpiece',
      camera: 'i518_{v}_Anchor_Camera',
    },
    textures: [],
  };
}

describe('i518 机模首帧同步初始化与双变体隔离', () => {
  it('keeps unprepared gltfRoot hidden until calibration, batching, variant visibility and coordinator binding complete', () => {
    const scene = new THREE.Scene();
    const gltfRoot = new THREE.Group();
    const geom = new THREE.PlaneGeometry(0.04, 0.08);
    const manifest = makeMinimalManifest();

    const whiteRoot = new THREE.Group();
    whiteRoot.name = manifest.variants.White;
    const blackRoot = new THREE.Group();
    blackRoot.name = manifest.variants.Black;

    const whiteBodyMat = new THREE.MeshStandardMaterial({ name: 'M_i518_White_Body', color: 0xffffff });
    const whiteBody = new THREE.Mesh(geom, whiteBodyMat);
    whiteBody.name = 'i518_White_FrontShell';
    whiteBody.castShadow = false;
    const whiteScreenRawMat = new THREE.MeshStandardMaterial({ name: 'M_i518_White_Screen', color: 0x111111 });
    const whiteScreen = new THREE.Mesh(geom, whiteScreenRawMat);
    whiteScreen.name = 'i518_White_ScreenLCD';
    const whiteGlass = new THREE.Mesh(geom, new THREE.MeshPhysicalMaterial({ name: 'M_i518_White_FrontGlass' }));
    whiteGlass.name = 'i518_White_FrontGlass';
    whiteRoot.add(whiteBody, whiteScreen, whiteGlass);

    const blackOnlyTex = new THREE.DataTexture(new Uint8Array([10, 10, 10, 255]), 1, 1, THREE.RGBAFormat);
    const blackBodyMat = new THREE.MeshStandardMaterial({
      name: 'M_i518_Black_Body',
      color: 0x111111,
      map: blackOnlyTex,
    });
    const blackBody = new THREE.Mesh(geom, blackBodyMat);
    blackBody.name = 'i518_Black_FrontShell';
    blackBody.castShadow = false;
    const blackScreen = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ name: 'M_i518_Black_Screen' }));
    blackScreen.name = 'i518_Black_ScreenLCD';
    blackRoot.add(blackBody, blackScreen);

    gltfRoot.add(whiteRoot, blackRoot);
    scene.add(gltfRoot);

    // 1. 刚加载完未初始化的 GLB 必须先隐藏，防止首帧 rAF 渲染出双变体 Z-fighting 与原始占位贴图
    hideUnpreparedPhoneRoot(gltfRoot);
    expect(gltfRoot.visible).toBe(false);

    const lcdCtrl = new LcdTextureController(false);
    const mockRenderer = {
      capabilities: { getMaxAnisotropy: () => 8 },
      transmissionResolutionScale: 1,
    } as unknown as THREE.WebGLRenderer;

    // 2. 同步执行初始化与变体绑定，确保首帧渲染前即完成材质校准、阴影开启与非活跃变体隐藏
    const handle = initializePhoneModelInScene({
      gltfRoot,
      manifest,
      gl: mockRenderer,
      scene,
      lcdController: lcdCtrl,
      quality: 'ultra',
      backlight: 0.85,
      keypadLed: 0,
      screenPowered: false,
      onFrameCommitted: () => {},
    });
    expect(handle.screenMaterials).toHaveLength(2);
    expect(gltfRoot.visible).toBe(false);

    syncPhoneVariantInScene({
      gltfRoot,
      manifest,
      variant: 'White',
      scene,
    });

    const coordinator = getSceneCoordinator(scene);
    expect(gltfRoot.visible).toBe(true);
    expect(whiteRoot.visible).toBe(true);
    expect(blackRoot.visible).toBe(false);
    expect(whiteBody.castShadow).toBe(true);
    expect(whiteScreen.material).not.toBe(whiteScreenRawMat);
    expect((whiteScreen.material as THREE.MeshStandardMaterial).map).toBe(lcdCtrl.texture);
    expect(coordinator.phoneRoot).toBe(gltfRoot);
    expect(coordinator.activeScreenMesh).toBe(whiteScreen);
    expect(coordinator.activeFrontGlassMesh).toBe(whiteGlass);
    expect(coordinator.ultraTransmissionActive).toBe(true);
    expect(coordinator.shadowDirty).toBe(true);
    expect(coordinator.stageDirty).toBe(true);
    expect(coordinator.gtaoExcludedObjects).toContain(whiteGlass);

    lcdCtrl.dispose();
    blackOnlyTex.dispose();
    geom.dispose();
  });
});
