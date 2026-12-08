import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useStore, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { RenderOptions } from '@/renderOptions';

export type ScenePostPipelineProps = Pick<RenderOptions, 'hdrOffscreen' | 'msaa' | 'gtao' | 'smaa' | 'bloom'>;

const FIREFLY_BLOOM_HIGH_PASS_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 defaultColor;
uniform float defaultOpacity;
uniform float luminosityThreshold;
uniform float smoothWidth;
varying vec2 vUv;

void main() {
  vec4 texel = texture2D( tDiffuse, vUv );
  float v = max( luminance( texel.xyz ), 1e-4 );
  float excess = max( v - luminosityThreshold, 0.0 );
  float softExcess = ( excess * excess ) / ( excess + max( smoothWidth, 0.25 ) );
  // Why: 对极端镜面反射尖峰（50~500+）做 Reinhard 限幅，彻底根治特殊角度下的核爆级 Bloom 爆闪。
  float clampedExcess = softExcess / ( 1.0 + softExcess * 0.85 );
  vec3 bloomRgb = texel.rgb * ( clampedExcess / v );
  gl_FragColor = vec4( mix( defaultColor.rgb, bloomRgb, step( 1e-5, clampedExcess ) ), 1.0 );
}
`;

/**
 * 遮罩透明玻璃、水晶键帽与接地阴影平面的毫米级实时 `GTAOPass`。
 * // Why: 在采集 G-buffer 深度/法线前临时隐藏 FrontGlass/CamLensGlass/CrystalCap 与地面软影平面，
 * // 露出下方高出基底 +0.44 mm 的金属分隔条与按键基底槽壁，避免键帽顶盖屏蔽金属条根部与键缝接触阴影。
 */
class MaskedGtaoPass extends GTAOPass {
  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    const hiddenForGtao: THREE.Object3D[] = [];
    this.scene.traverse((obj) => {
      if (
        obj.visible &&
        (obj.name.includes('FrontGlass') ||
          obj.name.includes('FrontTrimRim') ||
          obj.name.includes('CamLensGlass') ||
          obj.name.includes('CrystalCap') ||
          obj.userData.bbkExcludeFromGtao === true)
      ) {
        obj.visible = false;
        hiddenForGtao.push(obj);
      }
    });
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      for (const obj of hiddenForGtao) {
        obj.visible = true;
      }
    }
  }
}

/**
 * 可独立配置的线性离屏后处理管线：
 * `HalfFloatType` / `4× MSAA` → `RenderPass` → `[MaskedGtaoPass]` → `[UnrealBloomPass]` → `[SMAAPass]` → `OutputPass`（`AgX-MHC` + sRGB）。
 * // Why: 将 HDR 离屏靶、MSAA、GTAO、Bloom 与 SMAA 解耦为独立开关，并在线性 RGB 空间内严格按顺序组装，
 * // 同时对高光峰值限幅避免特殊视角爆闪，并兼容 R3F `frameloop="demand"` 按需重绘。
 */
export function ScenePostPipeline({ hdrOffscreen, msaa, gtao, smaa, bloom }: ScenePostPipelineProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const store = useStore();

  const composerRef = useRef<EffectComposer | null>(null);

  useEffect(() => {
    const state = store.getState();
    const curW = Math.max(1, state.size.width);
    const curH = Math.max(1, state.size.height);
    const curDpr = state.viewport.dpr || 1;
    const physW = Math.max(1, Math.round(curW * curDpr));
    const physH = Math.max(1, Math.round(curH * curDpr));

    const maxSamples = gl.capabilities.maxSamples || 0;
    const renderTarget = new THREE.WebGLRenderTarget(physW, physH, {
      type: hdrOffscreen ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: msaa ? Math.min(4, maxSamples) : 0,
    });
    const composer = new EffectComposer(gl, renderTarget);
    const disposables: Array<{ dispose: () => void }> = [];

    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);
    disposables.push(renderPass);

    if (gtao) {
      const gtaoPass = new MaskedGtaoPass(scene, camera, physW, physH);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.blendIntensity = 0.48;
      // Why: PoissonDenoiseShader 的 depthPhi 单位为视图空间米（原值 2.5 等同关闭深度保边），
      // 配合 4×4 MagicSquare 噪声周期（至少需 radius=6 才可平滑平均）；改为 3 mm 深度阈值、radius=6、scale=1.2 与 0.48 混合权重，保留键缝暗线同时消除白壳摩尔纹。
      gtaoPass.updateGtaoMaterial({
        radius: 0.0022,
        distanceExponent: 1.4,
        thickness: 0.0018,
        scale: 1.2,
        samples: 16,
        distanceFallOff: 1.0,
      });
      gtaoPass.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 0.003,
        normalPhi: 4.5,
        radius: 6,
        radiusExponent: 2,
        rings: 2,
        samples: 16,
      });
      composer.addPass(gtaoPass);
      disposables.push(gtaoPass, gtaoPass.gtaoMaterial, gtaoPass.blendMaterial);
    }

    if (bloom) {
      // Why: 高阈值 + Reinhard 峰值限幅 + 紧凑微辉光，仅让发光字符与极细微高光透亮而不致全键盘起雾或爆闪。
      const threshold = hdrOffscreen ? 1.45 : 0.95;
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(physW, physH), 0.11, 0.18, threshold);
      const highPassUniforms = bloomPass.highPassUniforms as Record<string, THREE.IUniform | undefined>;
      if (highPassUniforms.smoothWidth) {
        highPassUniforms.smoothWidth.value = 0.35;
      }
      bloomPass.materialHighPassFilter.fragmentShader = FIREFLY_BLOOM_HIGH_PASS_FRAGMENT;
      bloomPass.materialHighPassFilter.needsUpdate = true;
      composer.addPass(bloomPass);
      disposables.push(bloomPass);
    }

    if (smaa) {
      // Why: SMAAPass 必须在 HDR/GTAO/Bloom 之后的线性 RGB 空间且位于 OutputPass 之前执行。
      const smaaPass = new SMAAPass();
      composer.addPass(smaaPass);
      disposables.push(smaaPass);
    }

    const outputPass = new OutputPass();
    composer.addPass(outputPass);
    disposables.push(outputPass);

    composer.setPixelRatio(curDpr);
    composer.setSize(curW, curH);
    composerRef.current = composer;
    invalidate();

    // SMAAPass 内部 LUT data-URI 图像异步解码；启用时短延时补触发一次按需重绘保证首帧生效。
    const timer = smaa
      ? window.setTimeout(() => {
          invalidate();
        }, 60)
      : null;

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      if (composerRef.current === composer) {
        composerRef.current = null;
      }
      for (const item of disposables) {
        item.dispose();
      }
      composer.dispose();
      renderTarget.dispose();
      invalidate();
    };
  }, [hdrOffscreen, msaa, gtao, smaa, bloom, gl, scene, camera, store, invalidate]);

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
