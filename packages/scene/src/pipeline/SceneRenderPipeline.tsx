import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useStore, useThree } from '@react-three/fiber';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import type { QualityTier } from '@/materials/i518Materials';
import { DualKawaseBloom } from '@/pipeline/DualKawaseBloom';
import { FastGtaoController } from '@/pipeline/FastGtaoPass';
import { getSceneCoordinator, projectObjectScissorRect } from '@/pipeline/renderCoordinator';
import { createLinearCopyMaterial, createUberOutputMaterial } from '@/pipeline/uberOutputShader';
import type { RenderOptions } from '@/renderOptions';

export interface SceneRenderPipelineProps extends Pick<
  RenderOptions,
  'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'bloom' | 'agxOutput'
> {
  quality: QualityTier;
  benchmarkSpin?: boolean;
  vibrator?: boolean;
}

const LCD_OVERLAY_LAYER = 2;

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
}: SceneRenderPipelineProps) {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const store = useStore();

  const resRef = useRef<PipelineResources | null>(null);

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
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    // 若开启 MSAA，则需要独立的非 MSAA 静态舞台缓存（含 Color + Depth）供 LCD 增量快路径局部覆写；
    // 若未开启 MSAA，直接复用 mainTarget，零额外显存与拷贝开销。
    const stageCacheTarget =
      samples > 0
        ? new THREE.WebGLRenderTarget(physW, physH, {
            type: rtType,
            samples: 0,
            depthBuffer: true,
            stencilBuffer: false,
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

    // Ultra 自适应透射策略：动态旋转/拖拽期间切到高锐度薄层水晶键帽避免二次全场景透射，停稳后自动切回真透射并缓存
    if (quality === 'ultra') {
      const wantUltraTransmission = !continuousMotion && coordinator.stableFrames >= 1;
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
    const bezelMesh = coordinator.activeScreenBezelMesh;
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

    // ─── 路径 A：静态舞台缓存 + LCD 局部增量快路径（总计 3~4 Draw Calls）───
    if (canUseLcdFastPath && screenMesh && frontGlassMesh) {
      coordinator.lastFrameUsedFastPath = true;
      if (coordinator.lcdDirty) {
        coordinator.lcdDirty = false;
        // Why: 以 ScreenLCD 紧凑 2D 投影区域裁剪，并同步重绘不透明 ScreenLCD 与 ScreenInnerBezel 再叠加 FrontGlass，
        // 避免 FrontGlass 边缘在多次 LCD 刷新后于静态底图上重复混合发白。
        const lcdScissor = projectObjectScissorRect(screenMesh, camera, res.physW, res.physH, 2);
        if (lcdScissor) {
          const prevAutoClear = gl.autoClear;
          const prevShadowEnabled = gl.shadowMap.enabled;
          const prevBg = scene.background;
          const prevMask = camera.layers.mask;
          const screenMat = screenMesh.material as THREE.Material;
          const bezelMat = bezelMesh ? (bezelMesh.material as THREE.Material) : null;
          const prevDepthWrite = screenMat.depthWrite;
          const prevDepthFunc = screenMat.depthFunc;
          const prevBezelDepthWrite = bezelMat?.depthWrite ?? true;
          const prevBezelDepthFunc = bezelMat?.depthFunc ?? THREE.LessEqualDepth;

          screenMesh.layers.enable(LCD_OVERLAY_LAYER);
          if (bezelMesh) bezelMesh.layers.enable(LCD_OVERLAY_LAYER);
          frontGlassMesh.layers.enable(LCD_OVERLAY_LAYER);
          camera.layers.set(LCD_OVERLAY_LAYER);
          scene.background = null;
          gl.shadowMap.enabled = false;
          gl.autoClear = false;
          gl.toneMapping = THREE.NoToneMapping;
          screenMat.depthWrite = false;
          screenMat.depthFunc = THREE.LessEqualDepth;
          if (bezelMat) {
            bezelMat.depthWrite = false;
            bezelMat.depthFunc = THREE.LessEqualDepth;
          }

          try {
            gl.setRenderTarget(res.stageCacheTarget);
            gl.setScissor(lcdScissor.x, lcdScissor.y, lcdScissor.width, lcdScissor.height);
            gl.setScissorTest(true);
            gl.render(scene, camera);
          } finally {
            gl.setScissorTest(false);
            screenMat.depthWrite = prevDepthWrite;
            screenMat.depthFunc = prevDepthFunc;
            if (bezelMat) {
              bezelMat.depthWrite = prevBezelDepthWrite;
              bezelMat.depthFunc = prevBezelDepthFunc;
            }
            camera.layers.mask = prevMask;
            scene.background = prevBg;
            gl.shadowMap.enabled = prevShadowEnabled;
            gl.autoClear = prevAutoClear;
          }
        }
      }

      runFinalOutput(res.stageCacheTarget.texture);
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

    // 监测静止稳态：连续稳定后建立静态舞台底图 + 深度缓存，后续纯 LCD 刷新即切入 3 Draw Call 快路径
    if (continuousMotion) {
      coordinator.stableFrames = 0;
      coordinator.stageCacheValid = false;
    } else {
      coordinator.stableFrames += 1;
      // Ultra 模式下刚切到稳定帧时再触发一次重绘以切回真透射，完成后再锁定静态底图缓存
      if (quality === 'ultra' && coordinator.stableFrames === 1 && !coordinator.ultraTransmissionActive) {
        state.invalidate();
      } else if (coordinator.stableFrames >= 1 && !coordinator.stageCacheValid) {
        if (res.useMsaaTarget) {
          // 1. 将已 MSAA Resolve 的线性颜色拷贝到静态底图缓存
          gl.autoClear = false;
          gl.toneMapping = THREE.NoToneMapping;
          gl.setRenderTarget(res.stageCacheTarget);
          gl.clear(false, true, false);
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
    }
  }, 1);

  return null;
}
