import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame, useStore, useThree } from '@react-three/fiber';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import type { QualityTier } from '@/materials/i518Materials';
import { DualKawaseBloom } from '@/pipeline/DualKawaseBloom';
import { FastGtaoController } from '@/pipeline/FastGtaoPass';
import { renderLcdFastPathWithStencil } from '@/pipeline/lcdFastPath';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';
import { createLinearCopyMaterial, createUberOutputMaterial } from '@/pipeline/uberOutputShader';
import type { RenderOptions } from '@/renderOptions';

export interface SceneRenderPipelineProps extends Pick<
  RenderOptions,
  'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'bloom' | 'agxOutput'
> {
  quality: QualityTier;
  benchmarkSpin?: boolean;
  vibrator?: boolean;
  backdropCanvasRef?: RefObject<HTMLCanvasElement | null>;
  onBackdropUpdated?: () => void;
}

const BACKDROP_SYNC_INTERVAL_MS = 240;
const BACKDROP_MAX_WIDTH = 640;

interface PipelineResources {
  mainTarget: THREE.WebGLRenderTarget;
  stageCacheTarget: THREE.WebGLRenderTarget;
  smaaInputTarget: THREE.WebGLRenderTarget | null;
  smaaOutputTarget: THREE.WebGLRenderTarget | null;
  gtao: FastGtaoController | null;
  bloom: DualKawaseBloom | null;
  smaaPass: SMAAPass | null;
  outputPass: OutputPass | null;
  uberDirectMat: THREE.ShaderMaterial;
  uberLinearMat: THREE.ShaderMaterial;
  copyMat: THREE.ShaderMaterial;
  depthOnlyMat: THREE.MeshDepthMaterial;
  fsQuad: FullScreenQuad;
  white1x1: THREE.DataTexture;
  black1x1: THREE.DataTexture;
  physW: number;
  physH: number;
  useMsaaTarget: boolean;
}

function makeSolid1x1(r: number, g: number, b: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 统一的高性能 3D 渲染与后处理管线：
 * 1. **按需阴影更新**：`gl.shadowMap.autoUpdate = false`，仅当机身位姿/变体/灯光变更时重绘 ShadowMap；
 * 2. **静态舞台缓存 + LCD 局部增量快路径**：机身与相机静止后缓存线性底图与深度缓冲，
 *    模拟器 30~60Hz LCD 刷新仅重绘 `ScreenLCD + FrontGlass`（2 Draw Calls）+ 1 次 Uber Output，跳过 98% 场景算力；
 * 3. **动态帧极速后处理**：半分辨率 Scissor 裁剪 GTAO + 1/4 屏起跳 Dual Kawase Bloom + 单 Pass 合并输出；
 * 4. **Ultra 动态/静止自适应透射**：连续旋转时无缝切至高锐度薄层水晶键帽避免二次全场景透射，停稳后自动补画真透射并缓存。
 */
export function SceneRenderPipeline({
  quality,
  hdrOffscreen,
  msaa,
  gtao,
  smaa,
  bloom,
  agxOutput,
  benchmarkSpin = false,
  vibrator = false,
  backdropCanvasRef,
  onBackdropUpdated,
}: SceneRenderPipelineProps) {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const store = useStore();

  const resRef = useRef<PipelineResources | null>(null);
  const lastBackdropSyncAtRef = useRef(0);
  const backdropCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const onBackdropUpdatedRef = useRef(onBackdropUpdated);

  useEffect(() => {
    onBackdropUpdatedRef.current = onBackdropUpdated;
  }, [onBackdropUpdated]);

  useEffect(() => {
    const state = store.getState();
    const { gl, scene, camera, invalidate } = state;
    const curW = Math.max(1, state.size.width);
    const curH = Math.max(1, state.size.height);
    const curDpr = state.viewport.dpr || 1;
    const physW = Math.max(1, Math.round(curW * curDpr));
    const physH = Math.max(1, Math.round(curH * curDpr));

    const maxSamples = gl.capabilities.maxSamples || 0;
    const samples = msaa ? Math.min(4, maxSamples) : 0;
    const rtType = hdrOffscreen ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const mainTarget = new THREE.WebGLRenderTarget(physW, physH, {
      type: rtType,
      samples,
      depthBuffer: true,
      // Why: WebGL2 使用 DEPTH24_STENCIL8 打包缓冲（同为 4B/px 零额外显存），供 LCD 增量快路径做像素级 Stencil 遮罩，
      // 防止 FrontGlass 在斜角 AABB Scissor 内对屏幕外机身区域反复叠加混合。
      stencilBuffer: true,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    // 若开启 MSAA，则需要独立的非 MSAA 静态舞台缓存（含 Color + Depth + Stencil）供 LCD 增量快路径局部覆写；
    // 若未开启 MSAA，直接复用 mainTarget，零额外显存与拷贝开销。
    const stageCacheTarget =
      samples > 0
        ? new THREE.WebGLRenderTarget(physW, physH, {
            type: rtType,
            samples: 0,
            depthBuffer: true,
            stencilBuffer: true,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
          })
        : mainTarget;

    const gtaoCtrl = gtao ? new FastGtaoController(camera, physW, physH) : null;
    const bloomCtrl = bloom ? new DualKawaseBloom(physW, physH, hdrOffscreen) : null;

    let smaaInputTarget: THREE.WebGLRenderTarget | null = null;
    let smaaOutputTarget: THREE.WebGLRenderTarget | null = null;
    let smaaPass: SMAAPass | null = null;
    let outputPass: OutputPass | null = null;
    if (smaa) {
      smaaInputTarget = new THREE.WebGLRenderTarget(physW, physH, {
        type: rtType,
        depthBuffer: false,
        stencilBuffer: false,
      });
      smaaOutputTarget = new THREE.WebGLRenderTarget(physW, physH, {
        type: rtType,
        depthBuffer: false,
        stencilBuffer: false,
      });
      smaaPass = new SMAAPass();
      smaaPass.setSize(physW, physH);
      outputPass = new OutputPass();
      outputPass.setSize(physW, physH);
    }

    const uberDirectMat = createUberOutputMaterial(true);
    const uberLinearMat = createUberOutputMaterial(false);
    const copyMat = createLinearCopyMaterial();
    const depthOnlyMat = new THREE.MeshDepthMaterial();
    depthOnlyMat.colorWrite = false;
    depthOnlyMat.depthWrite = true;

    const white1x1 = makeSolid1x1(255, 255, 255);
    const black1x1 = makeSolid1x1(0, 0, 0);

    const resources: PipelineResources = {
      mainTarget,
      stageCacheTarget,
      smaaInputTarget,
      smaaOutputTarget,
      gtao: gtaoCtrl,
      bloom: bloomCtrl,
      smaaPass,
      outputPass,
      uberDirectMat,
      uberLinearMat,
      copyMat,
      depthOnlyMat,
      fsQuad: new FullScreenQuad(undefined),
      white1x1,
      black1x1,
      physW,
      physH,
      useMsaaTarget: samples > 0,
    };

    resRef.current = resources;

    // 启用按需阴影更新模式，由协调器精确控制 shadowMap 重绘时机
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;

    const coordinator = getSceneCoordinator(scene);
    coordinator.markShadowDirty();
    invalidate();

    // SMAAPass 内部 LUT data-URI 异步解码；启用时补触发一次重绘保证首帧生效
    const smaaTimer = smaa ? window.setTimeout(() => invalidate(), 60) : null;

    return () => {
      if (smaaTimer !== null) window.clearTimeout(smaaTimer);
      if (resRef.current === resources) resRef.current = null;
      mainTarget.dispose();
      if (stageCacheTarget !== mainTarget) stageCacheTarget.dispose();
      smaaInputTarget?.dispose();
      smaaOutputTarget?.dispose();
      gtaoCtrl?.dispose();
      bloomCtrl?.dispose();
      smaaPass?.dispose();
      outputPass?.dispose();
      uberDirectMat.dispose();
      uberLinearMat.dispose();
      copyMat.dispose();
      depthOnlyMat.dispose();
      resources.fsQuad.dispose();
      white1x1.dispose();
      black1x1.dispose();
      invalidate();
    };
  }, [hdrOffscreen, msaa, gtao, smaa, bloom, store]);

  useEffect(() => {
    const res = resRef.current;
    if (!res) return;
    const { scene, invalidate } = store.getState();
    const physW = Math.max(1, Math.round(size.width * dpr));
    const physH = Math.max(1, Math.round(size.height * dpr));
    if (res.physW === physW && res.physH === physH) return;
    res.physW = physW;
    res.physH = physH;
    res.mainTarget.setSize(physW, physH);
    if (res.stageCacheTarget !== res.mainTarget) {
      res.stageCacheTarget.setSize(physW, physH);
    }
    res.smaaInputTarget?.setSize(physW, physH);
    res.smaaOutputTarget?.setSize(physW, physH);
    res.gtao?.setSize(physW, physH);
    res.bloom?.setSize(physW, physH);
    res.smaaPass?.setSize(physW, physH);
    res.outputPass?.setSize(physW, physH);
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  }, [size.width, size.height, dpr, store]);

  useEffect(() => {
    const { gl, scene, invalidate } = store.getState();
    gl.toneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    getSceneCoordinator(scene).markStageDirty(false);
    invalidate();
  }, [agxOutput, store]);

  useFrame((state) => {
    const res = resRef.current;
    if (!res) return;
    const { gl, scene, camera } = state;

    const coordinator = getSceneCoordinator(scene);
    const cameraMoved = coordinator.syncCameraMotion(camera);
    const continuousMotion = benchmarkSpin || vibrator || cameraMoved;

    // 在绘制前把本帧待提交的 LCD ROI 脏矩形通过 `texSubImage2D` 刷入显存
    coordinator.flushLcdTexture?.(gl);

    // Ultra 自适应透射策略：仅在相机连续拖拽/旋转/震动等连续运动期间临时切至薄层水晶键帽，
    // 静态交互（如按动单个实体按键、背光变化）不触发全键盘材质切换，避免其余 15 个按键产生集体“下沉/回弹”假象。
    if (continuousMotion) {
      coordinator.motionStableFrames = 0;
    }
    if (quality === 'ultra') {
      const wantUltraTransmission = !continuousMotion && coordinator.motionStableFrames >= 1;
      if (coordinator.ultraTransmissionActive !== wantUltraTransmission) {
        coordinator.setUltraTransmissionMode?.(wantUltraTransmission);
        coordinator.ultraTransmissionActive = wantUltraTransmission;
        coordinator.markStageDirty(false);
      }
    } else if (coordinator.ultraTransmissionActive) {
      coordinator.setUltraTransmissionMode?.(false);
      coordinator.ultraTransmissionActive = false;
    }

    const desiredToneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    const screenMesh = coordinator.activeScreenMesh;
    const frontGlassMesh = coordinator.activeFrontGlassMesh;

    const canUseLcdFastPath =
      !continuousMotion &&
      !coordinator.stageDirty &&
      coordinator.stageCacheValid &&
      Boolean(screenMesh && frontGlassMesh && screenMesh.visible);

    const runFinalOutput = (sceneTexture: THREE.Texture) => {
      const aoTex = res.gtao ? res.gtao.aoTexture : res.white1x1;
      const bloomTex = res.bloom ? res.bloom.bloomTexture : res.black1x1;

      if (res.smaaPass && res.outputPass && res.smaaInputTarget && res.smaaOutputTarget) {
        res.uberLinearMat.uniforms.tScene!.value = sceneTexture;
        res.uberLinearMat.uniforms.tAo!.value = aoTex;
        res.uberLinearMat.uniforms.tBloom!.value = bloomTex;
        res.uberLinearMat.uniforms.uGtaoEnabled!.value = res.gtao ? 1.0 : 0.0;
        res.uberLinearMat.uniforms.uBloomEnabled!.value = res.bloom ? 1.0 : 0.0;
        gl.toneMapping = THREE.NoToneMapping;
        gl.setRenderTarget(res.smaaInputTarget);
        res.fsQuad.material = res.uberLinearMat;
        res.fsQuad.render(gl);

        res.smaaPass.render(gl, res.smaaOutputTarget, res.smaaInputTarget, 0, false);
        gl.toneMapping = desiredToneMapping;
        res.outputPass.renderToScreen = true;
        res.outputPass.render(gl, res.smaaInputTarget, res.smaaOutputTarget, 0, false);
      } else {
        res.uberDirectMat.uniforms.tScene!.value = sceneTexture;
        res.uberDirectMat.uniforms.tAo!.value = aoTex;
        res.uberDirectMat.uniforms.tBloom!.value = bloomTex;
        res.uberDirectMat.uniforms.uGtaoEnabled!.value = res.gtao ? 1.0 : 0.0;
        res.uberDirectMat.uniforms.uBloomEnabled!.value = res.bloom ? 1.0 : 0.0;
        gl.toneMapping = desiredToneMapping;
        gl.setRenderTarget(null);
        res.fsQuad.material = res.uberDirectMat;
        res.fsQuad.render(gl);
      }
    };

    const syncBackdropCanvas = (force: boolean) => {
      const dst = backdropCanvasRef?.current;
      if (!dst) return;
      const now = performance.now();
      if (!force && now - lastBackdropSyncAtRef.current < BACKDROP_SYNC_INTERVAL_MS) {
        return;
      }
      const src = gl.domElement;
      if (src.width <= 0 || src.height <= 0) return;

      // Why: Liquid Glass 采样背景后均叠加毛玻璃模糊与边缘折射，1/2 且上限 640px 宽的 2D 镜像层仅占原像素 1/16，
      // 既可在默认帧缓冲 Swap 前同步抓取真实 3D 手机画面（无需 preserveDrawingBuffer: true），又不回退 3D 性能。
      const scale = Math.min(0.5, BACKDROP_MAX_WIDTH / src.width);
      const dstW = Math.max(1, Math.round(src.width * scale));
      const dstH = Math.max(1, Math.round(src.height * scale));
      if (dst.width !== dstW || dst.height !== dstH) {
        dst.width = dstW;
        dst.height = dstH;
        backdropCtxRef.current = null;
      }
      const ctx = (backdropCtxRef.current ??= dst.getContext('2d'));
      if (!ctx) return;
      ctx.drawImage(src, 0, 0, dstW, dstH);
      lastBackdropSyncAtRef.current = now;
      onBackdropUpdatedRef.current?.();
      coordinator.onBackdropFrameRendered?.(gl, force);
    };

    // ─── 路径 A：静态舞台缓存 + LCD 局部增量快路径（Stencil 像素级遮罩，总计 2 Draw Calls + 1 Uber）───
    if (canUseLcdFastPath && screenMesh && frontGlassMesh) {
      coordinator.lastFrameUsedFastPath = true;
      let lcdUpdated = false;
      if (coordinator.lcdDirty) {
        coordinator.lcdDirty = false;
        lcdUpdated = renderLcdFastPathWithStencil({
          gl,
          scene,
          camera,
          stageCacheTarget: res.stageCacheTarget,
          screenMesh,
          frontGlassMesh,
          physW: res.physW,
          physH: res.physH,
        });
      }

      runFinalOutput(res.stageCacheTarget.texture);
      if (lcdUpdated) {
        syncBackdropCanvas(false);
      }
      return;
    }

    // ─── 路径 B：完整动态渲染路径（按需 ShadowMap + 半分辨率裁剪 GTAO + Dual Kawase Bloom）───
    coordinator.lastFrameUsedFastPath = false;

    const shadowEnabled = quality !== 'low';
    gl.shadowMap.enabled = shadowEnabled;
    if (shadowEnabled && coordinator.shadowDirty) {
      gl.shadowMap.needsUpdate = true;
      coordinator.shadowDirty = false;
    }

    const prevAutoClear = gl.autoClear;
    gl.autoClear = true;
    gl.toneMapping = THREE.NoToneMapping;
    gl.setScissorTest(false);
    gl.setRenderTarget(res.mainTarget);
    gl.render(scene, camera);
    gl.autoClear = prevAutoClear;

    if (res.gtao) {
      res.gtao.render(gl, scene, camera, coordinator);
    }

    if (res.bloom) {
      res.bloom.render(gl, res.mainTarget.texture);
    }

    runFinalOutput(res.mainTarget.texture);

    coordinator.stageDirty = false;
    coordinator.lcdDirty = false;

    // 监测静止稳态：连续稳定后建立静态舞台底图 + 深度缓存，后续纯 LCD 刷新即切入 Stencil 快路径
    let justSettled = false;
    if (continuousMotion) {
      coordinator.stableFrames = 0;
      coordinator.motionStableFrames = 0;
      coordinator.stageCacheValid = false;
    } else {
      coordinator.stableFrames += 1;
      coordinator.motionStableFrames += 1;
      if (quality === 'ultra' && !coordinator.ultraTransmissionActive && coordinator.motionStableFrames >= 1) {
        state.invalidate();
      } else if (coordinator.stableFrames >= 1 && !coordinator.stageCacheValid) {
        justSettled = true;
      }
    }

    // Why: 在切换至离屏 stageCacheTarget 之前立即同步当前默认帧缓冲至 2D 镜像背景，避免驱动在 FBO 切换后隐式失效。
    syncBackdropCanvas(justSettled);

    if (justSettled) {
      if (res.useMsaaTarget) {
        // 1. 将已 MSAA Resolve 的线性颜色拷贝到静态底图缓存
        gl.autoClear = false;
        gl.toneMapping = THREE.NoToneMapping;
        gl.setRenderTarget(res.stageCacheTarget);
        gl.clear(false, true, true);
        res.copyMat.uniforms.tDiffuse!.value = res.mainTarget.texture;
        res.fsQuad.material = res.copyMat;
        res.fsQuad.render(gl);

        // 2. 一次性写入静态不透明机身深度缓冲（临时隐藏透明玻璃以免覆盖 ScreenLCD 深度），保证任意斜角遮挡精确
        const prevOverride = scene.overrideMaterial;
        const prevBg = scene.background;
        const prevShadow = gl.shadowMap.enabled;
        const hiddenForDepth: THREE.Object3D[] = [];
        for (let i = 0; i < coordinator.gtaoExcludedObjects.length; i++) {
          const obj = coordinator.gtaoExcludedObjects[i]!;
          if (obj.visible) {
            obj.visible = false;
            hiddenForDepth.push(obj);
          }
        }
        scene.overrideMaterial = res.depthOnlyMat;
        scene.background = null;
        gl.shadowMap.enabled = false;
        try {
          gl.render(scene, camera);
        } finally {
          for (let i = 0; i < hiddenForDepth.length; i++) {
            hiddenForDepth[i]!.visible = true;
          }
          scene.overrideMaterial = prevOverride;
          scene.background = prevBg;
          gl.shadowMap.enabled = prevShadow;
        }
        gl.autoClear = prevAutoClear;
      }
      coordinator.stageCacheValid = true;
    }
  }, 1);

  return null;
}
