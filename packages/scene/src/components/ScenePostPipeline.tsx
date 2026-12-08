import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';

/**
 * 线性 HDR（`HalfFloatType` 4× MSAA）+ 线性空间 `SMAAPass` + 后置 `OutputPass`（`AgX - Medium High Contrast`）后处理管线。
 * // Why: 在 High / Ultra 画质下将场景先渲染到多重采样线性 HDR 缓冲区再做 SMAA 与色调映射，
 * // 彻底消除金属中框、清漆高光与斜面轮廓锯齿，并兼容 R3F `frameloop="demand"`。
 */
export function ScenePostPipeline() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);

  const composerRef = useRef<EffectComposer | null>(null);

  useEffect(() => {
    const maxSamples = gl.capabilities.maxSamples || 0;
    const renderTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: Math.min(4, maxSamples),
    });
    const composer = new EffectComposer(gl, renderTarget);
    const renderPass = new RenderPass(scene, camera);
    const smaaPass = new SMAAPass();
    const outputPass = new OutputPass();

    // Why: SMAAPass 必须在线性 RGB 空间且位于 OutputPass（AgX-MHC + sRGB 输出）之前执行。
    composer.addPass(renderPass);
    composer.addPass(smaaPass);
    composer.addPass(outputPass);

    composerRef.current = composer;

    // SMAAPass 内部两张 LUT data-URI 图像异步解码；短延时补触发一次按需重绘保证首帧生效。
    const timer = window.setTimeout(() => {
      invalidate();
    }, 60);

    return () => {
      window.clearTimeout(timer);
      if (composerRef.current === composer) {
        composerRef.current = null;
      }
      renderPass.dispose();
      smaaPass.dispose();
      outputPass.dispose();
      composer.dispose();
      renderTarget.dispose();
    };
  }, [gl, scene, camera, invalidate]);

  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    composer.setPixelRatio(dpr);
    composer.setSize(size.width, size.height);
    invalidate();
  }, [size.width, size.height, dpr, invalidate]);

  useFrame(() => {
    composerRef.current?.render();
  }, 1);

  return null;
}
