import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame, useStore, useThree } from '@react-three/fiber';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import type { QualityTier } from '@/materials/i518Materials';
import { BackdropMotion } from '@/pipeline/backdropMotion';
import { DualKawaseBloom } from '@/pipeline/DualKawaseBloom';
import { FastGtaoController } from '@/pipeline/FastGtaoPass';
import { renderLcdFastPathWithStencil } from '@/pipeline/lcdFastPath';
import { getSceneCoordinator, projectObjectScissorRect, type ScissorRect } from '@/pipeline/renderCoordinator';
import { createLinearCopyMaterial, createUberOutputMaterial } from '@/pipeline/uberOutputShader';
import type { RenderOptions } from '@/renderOptions';
import type { PhoneBenchSceneProps } from '@/types';

export interface SceneRenderPipelineProps extends Pick<
  RenderOptions,
  'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'bloom' | 'agxOutput'
> {
  quality: QualityTier;
  benchmarkSpin?: boolean;
  vibrator?: boolean;
  backdropCanvasRef?: RefObject<HTMLCanvasElement | null>;
  onBackdropFrame?: PhoneBenchSceneProps['onBackdropFrame'];
}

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
 * 4. **Ultra 一致性真透射**：极致画质在拖拽旋转与静止全程保持同一套水晶键帽真透射材质，避免切换材质折射偏移引发全按键集体“按压/回弹”假象。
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
  onBackdropFrame,
}: SceneRenderPipelineProps) {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const store = useStore();

  const resRef = useRef<PipelineResources | null>(null);
  const [backdropMotion] = useState(() => new BackdropMotion());
  const snapshotRequested = useRef(false);
  const requestSnapshot = useCallback(() => {
    if (snapshotRequested.current || !resRef.current) return;
    snapshotRequested.current = true;
    store.getState().invalidate();
  }, [store]);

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

  useFrame((state, delta) => {
    const res = resRef.current;
    if (!res) return;
    const { gl, scene, camera } = state;

    const coordinator = getSceneCoordinator(scene);
    const cameraMoved = coordinator.syncCameraMotion(camera);
    const continuousMotion = benchmarkSpin || vibrator || cameraMoved || coordinator.isBodyAnimating;

    // 在绘制前把本帧待提交的 LCD ROI 脏矩形通过 `texSubImage2D` 刷入显存
    coordinator.flushLcdTexture?.(gl);

    // Why: Ultra 真透射与 thinMaterial 近似在折射偏移与暗槽明暗上存在明显差异；
    // 若在旋转镜头时动态切换两套键帽材质，会在起拖与停稳瞬间造成 16 颗按键集体“按压/回弹”的视觉假象。
    // 因此 Ultra 档全程保持真透射材质一致，仅在画质档位变更时切换。
    if (continuousMotion) {
      coordinator.motionStableFrames = 0;
    }
    const wantUltraTransmission = quality === 'ultra';
    if (coordinator.ultraTransmissionActive !== wantUltraTransmission) {
      coordinator.setUltraTransmissionMode?.(wantUltraTransmission);
      coordinator.ultraTransmissionActive = wantUltraTransmission;
      coordinator.markStageDirty(false);
    }

    const desiredToneMapping = agxOutput ? THREE.CustomToneMapping : THREE.NoToneMapping;
    const screenMesh = coordinator.activeScreenMesh;
    const frontGlassMesh = coordinator.activeFrontGlassMesh;

    const canUseLcdFastPath =
      !continuousMotion &&
      !coordinator.stageDirty &&
      coordinator.stageCacheValid &&
      Boolean(screenMesh && frontGlassMesh && screenMesh.visible);
    coordinator.lastFrameContinuousRender = !canUseLcdFastPath && continuousMotion;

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

    const syncBackdropCanvas = (force: boolean, damage: ScissorRect | null) => {
      const dst = backdropCanvasRef?.current;
      const full = force || snapshotRequested.current;
      snapshotRequested.current = false;
      if (dst && onBackdropFrame?.(gl.domElement, dst, full ? null : damage, requestSnapshot)) {
        coordinator.onBackdropFrameRendered?.(gl, full);
      }
    };

    // Why: Three.js 默认 `gl.info.autoReset = true`，末尾全屏 FullScreenQuad 输出会把整帧绘制调用与三角面清零为 1/1；
    // 在单帧管线起止手动关闭并汇总所有 Pass（阴影、主场景、GTAO、Bloom、LCD 快路径与输出）的真实计数。
    const prevInfoAutoReset = gl.info.autoReset;
    gl.info.autoReset = false;
    gl.info.reset();
    let frameCommitted = false;
    let shouldUpdateGeometryStats = false;

    try {
      // ─── 路径 A：静态舞台缓存 + LCD 局部增量快路径（Stencil 像素级遮罩，总计 2 Draw Calls + 1 Uber）───
      if (canUseLcdFastPath && screenMesh && frontGlassMesh) {
        coordinator.lastFrameUsedFastPath = true;
        let lcdUpdated = false;
        let lcdRect: ScissorRect | null = null;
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
            onRendered: (rect) => {
              lcdRect = rect;
            },
          });
        }

        runFinalOutput(res.stageCacheTarget.texture);
        if (lcdUpdated || snapshotRequested.current) {
          syncBackdropCanvas(false, lcdRect);
        }
        shouldUpdateGeometryStats = lcdUpdated || coordinator.lastFrameDrawCalls === 0;
        frameCommitted = true;
        return;
      }

      // ─── 路径 B：完整动态渲染路径（按需 ShadowMap + 半分辨率裁剪 GTAO + Dual Kawase Bloom）───
      coordinator.lastFrameUsedFastPath = false;
      shouldUpdateGeometryStats = true;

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
        if (coordinator.stableFrames >= 1 && !coordinator.stageCacheValid) {
          justSettled = true;
        }
      }

      // Why: 在切换至离屏 stageCacheTarget 之前立即同步当前默认帧缓冲至 2D 镜像背景，避免驱动在 FBO 切换后隐式失效。
      if (onBackdropFrame) {
        if (
          backdropMotion.shouldDefer(state.clock.elapsedTime, delta, continuousMotion && !snapshotRequested.current)
        ) {
          // Why: 按需渲染可能在这一帧结束，显式保留下次提交，防止漏掉终点。
          state.invalidate();
        } else {
          const current = res.gtao
            ? res.gtao.phoneScissor
            : projectObjectScissorRect(coordinator.phoneRoot, camera, res.physW, res.physH, 12);
          syncBackdropCanvas(justSettled, backdropMotion.damage(current));
        }
      }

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
      frameCommitted = true;
    } finally {
      if (frameCommitted && shouldUpdateGeometryStats) {
        coordinator.lastFrameDrawCalls = gl.info.render.calls;
        coordinator.lastFrameTriangles = gl.info.render.triangles;
      }
      gl.info.autoReset = prevInfoAutoReset;
      if (frameCommitted) {
        coordinator.onFrameCommitted?.(gl, coordinator.lastFrameUsedFastPath);
      }
    }
  }, 1);

  return null;
}
