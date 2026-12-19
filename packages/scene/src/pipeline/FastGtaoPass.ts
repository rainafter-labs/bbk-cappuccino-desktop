import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { generateMagicSquareNoise, GTAOShader } from 'three/examples/jsm/shaders/GTAOShader.js';
import {
  generatePdSamplePointInitializer,
  PoissonDenoiseShader,
} from 'three/examples/jsm/shaders/PoissonDenoiseShader.js';
import { projectObjectScissorRect, type SceneRenderCoordinator, type ScissorRect } from '@/pipeline/renderCoordinator';

const savedClearColor = new THREE.Color();

/**
 * 半分辨率 + 视锥手机包围盒 Scissor 裁剪的高速毫米级 GTAO 处理器。
 * // Why: 原始 Three.js `GTAOPass` 在全物理分辨率（含超采样）上对占屏 80% 的纯背景执行 16+16 次采样与两次全屏 Copy/Blend；
 * // 本类改为 0.5× 半分辨率（1/4 像素）+ 手机 2D 投影 Scissor 裁剪 + 8×8 深度保边采样，并直接输出 `aoTexture` 供 UberPass 一次融合，
 * // 综合将 GTAO 算力压低 25×~40× 而键缝暗线观感几乎无损。
 */
export class FastGtaoController {
  private width: number;
  private height: number;
  private readonly normalRenderTarget: THREE.WebGLRenderTarget;
  private readonly gtaoRenderTarget: THREE.WebGLRenderTarget;
  private readonly pdRenderTarget: THREE.WebGLRenderTarget;
  private readonly depthTexture: THREE.DepthTexture;
  private readonly normalMaterial: THREE.MeshNormalMaterial;
  private readonly gtaoMaterial: THREE.ShaderMaterial;
  private readonly pdMaterial: THREE.ShaderMaterial;
  private readonly gtaoNoiseTexture: THREE.DataTexture;
  private readonly pdNoiseTexture: THREE.DataTexture;
  private readonly fsQuad: FullScreenQuad;
  private lastScissor: ScissorRect | null = null;

  constructor(camera: THREE.Camera, fullWidth: number, fullHeight: number) {
    // 半分辨率（向上取整，至少 16px）
    this.width = Math.max(16, Math.ceil(fullWidth * 0.5));
    this.height = Math.max(16, Math.ceil(fullHeight * 0.5));

    this.depthTexture = new THREE.DepthTexture(this.width, this.height);
    this.depthTexture.format = THREE.DepthStencilFormat;
    this.depthTexture.type = THREE.UnsignedInt248Type;

    this.normalRenderTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      depthTexture: this.depthTexture,
    });

    this.gtaoRenderTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    this.pdRenderTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });

    this.gtaoNoiseTexture = generateMagicSquareNoise();
    this.pdNoiseTexture = this.generatePdNoise();

    this.normalMaterial = new THREE.MeshNormalMaterial();
    this.normalMaterial.blending = THREE.NoBlending;

    this.gtaoMaterial = new THREE.ShaderMaterial({
      defines: {
        ...GTAOShader.defines,
        PERSPECTIVE_CAMERA: camera instanceof THREE.PerspectiveCamera ? 1 : 0,
        SAMPLES: 8,
      },
      uniforms: THREE.UniformsUtils.clone(GTAOShader.uniforms),
      vertexShader: GTAOShader.vertexShader,
      fragmentShader: GTAOShader.fragmentShader,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.gtaoMaterial.uniforms.tNormal!.value = this.normalRenderTarget.texture;
    this.gtaoMaterial.uniforms.tDepth!.value = this.depthTexture;
    this.gtaoMaterial.uniforms.tNoise!.value = this.gtaoNoiseTexture;
    (this.gtaoMaterial.uniforms.resolution!.value as THREE.Vector2).set(this.width, this.height);
    this.gtaoMaterial.uniforms.radius!.value = 0.0022;
    this.gtaoMaterial.uniforms.distanceExponent!.value = 1.4;
    this.gtaoMaterial.uniforms.thickness!.value = 0.0018;
    this.gtaoMaterial.uniforms.scale!.value = 1.22;
    this.gtaoMaterial.uniforms.distanceFallOff!.value = 1.0;

    const pdSamples = 8;
    const pdRings = 2;
    const pdRadiusExponent = 2;
    this.pdMaterial = new THREE.ShaderMaterial({
      defines: {
        ...PoissonDenoiseShader.defines,
        SAMPLES: pdSamples,
        SAMPLE_VECTORS: generatePdSamplePointInitializer(pdSamples, pdRings, pdRadiusExponent),
      },
      uniforms: THREE.UniformsUtils.clone(PoissonDenoiseShader.uniforms),
      vertexShader: PoissonDenoiseShader.vertexShader,
      fragmentShader: PoissonDenoiseShader.fragmentShader,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.pdMaterial.uniforms.tDiffuse!.value = this.gtaoRenderTarget.texture;
    this.pdMaterial.uniforms.tNormal!.value = this.normalRenderTarget.texture;
    this.pdMaterial.uniforms.tDepth!.value = this.depthTexture;
    this.pdMaterial.uniforms.tNoise!.value = this.pdNoiseTexture;
    (this.pdMaterial.uniforms.resolution!.value as THREE.Vector2).set(this.width, this.height);
    this.pdMaterial.uniforms.lumaPhi!.value = 10;
    this.pdMaterial.uniforms.depthPhi!.value = 0.003;
    this.pdMaterial.uniforms.normalPhi!.value = 4.5;
    // 半分辨率下同步减半像素滤波半径以保持完全一致的物理模糊尺度
    this.pdMaterial.uniforms.radius!.value = 3.5;

    this.fsQuad = new FullScreenQuad(undefined);
  }

  private generatePdNoise(size = 64): THREE.DataTexture {
    const data = new Uint8Array(size * size * 4);
    // 确定性低差异哈希噪声，避免依赖额外噪声模块并确保渲染结果稳定可复现
    for (let i = 0; i < size * size; i++) {
      const n = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const frac = n - Math.floor(n);
      const v = Math.floor(frac * 255);
      const o = i * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    return tex;
  }

  get aoTexture(): THREE.Texture {
    return this.pdRenderTarget.texture;
  }
  // Why: 复用 AO 已计算的投影范围，避免玻璃每帧再次遍历机身节点。
  get phoneScissor(): ScissorRect | null {
    const r = this.lastScissor;
    return r && { x: r.x * 2, y: r.y * 2, width: r.width * 2, height: r.height * 2 };
  }

  setSize(fullWidth: number, fullHeight: number): void {
    const w = Math.max(16, Math.ceil(fullWidth * 0.5));
    const h = Math.max(16, Math.ceil(fullHeight * 0.5));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.normalRenderTarget.setSize(w, h);
    this.gtaoRenderTarget.setSize(w, h);
    this.pdRenderTarget.setSize(w, h);
    (this.gtaoMaterial.uniforms.resolution!.value as THREE.Vector2).set(w, h);
    (this.pdMaterial.uniforms.resolution!.value as THREE.Vector2).set(w, h);
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    coordinator: SceneRenderCoordinator,
  ): void {
    const persp = camera as THREE.PerspectiveCamera;
    const prevAutoClear = renderer.autoClear;
    const prevOverride = scene.overrideMaterial;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevShadowEnabled = renderer.shadowMap.enabled;
    const prevBg = scene.background;
    const prevEnv = scene.environment;
    renderer.getClearColor(savedClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // 计算半分辨率下的紧凑手机包围盒裁剪区域（留 10px 给 3.5px 半径泊松降噪）
    const scissor = projectObjectScissorRect(coordinator.phoneRoot, camera, this.width, this.height, 10);

    // 隐藏缓存的透明玻璃、水晶键帽及背景地面（零 `scene.traverse` 开销）
    const hiddenNow: THREE.Object3D[] = [];
    for (let i = 0; i < coordinator.gtaoExcludedObjects.length; i++) {
      const obj = coordinator.gtaoExcludedObjects[i]!;
      if (obj.visible) {
        obj.visible = false;
        hiddenNow.push(obj);
      }
    }

    try {
      renderer.shadowMap.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = false;

      // 1. 仅在有可见手机包围盒时渲染半分辨率法线+深度 G-Buffer
      renderer.setRenderTarget(this.normalRenderTarget);
      renderer.setScissorTest(false);
      renderer.setClearColor(0x7777ff, 1.0);
      renderer.clear(true, true, true);

      if (scissor) {
        scene.background = null;
        scene.environment = null;
        scene.overrideMaterial = this.normalMaterial;
        renderer.setScissor(scissor.x, scissor.y, scissor.width, scissor.height);
        renderer.setScissorTest(true);
        renderer.render(scene, camera);
        renderer.setScissorTest(false);
        scene.overrideMaterial = prevOverride;
        scene.background = prevBg;
        scene.environment = prevEnv;
      }

      // 2. 清空 AO 缓冲为白色（1.0 = 无遮蔽），并仅对手机 Scissor 区域跑 8-tap GTAO
      renderer.setRenderTarget(this.gtaoRenderTarget);
      renderer.setClearColor(0xffffff, 1.0);
      renderer.clear(true, false, false);

      if (scissor) {
        this.gtaoMaterial.uniforms.cameraNear!.value = persp.near;
        this.gtaoMaterial.uniforms.cameraFar!.value = persp.far;
        (this.gtaoMaterial.uniforms.cameraProjectionMatrix!.value as THREE.Matrix4).copy(camera.projectionMatrix);
        (this.gtaoMaterial.uniforms.cameraProjectionMatrixInverse!.value as THREE.Matrix4).copy(
          camera.projectionMatrixInverse,
        );
        (this.gtaoMaterial.uniforms.cameraWorldMatrix!.value as THREE.Matrix4).copy(camera.matrixWorld);
        renderer.setScissor(scissor.x, scissor.y, scissor.width, scissor.height);
        renderer.setScissorTest(true);
        this.fsQuad.material = this.gtaoMaterial;
        this.fsQuad.render(renderer);
        renderer.setScissorTest(false);
      }

      // 3. 清空 Denoise 缓冲为白色（若上次裁剪区与本次不同，全清保证边缘干净），仅对 Scissor 区域执行 8-tap 深度保边泊松降噪
      renderer.setRenderTarget(this.pdRenderTarget);
      renderer.setClearColor(0xffffff, 1.0);
      if (this.lastScissor || !scissor) {
        renderer.clear(true, false, false);
      }
      this.lastScissor = scissor;

      if (scissor) {
        (this.pdMaterial.uniforms.cameraProjectionMatrixInverse!.value as THREE.Matrix4).copy(
          camera.projectionMatrixInverse,
        );
        renderer.setScissor(scissor.x, scissor.y, scissor.width, scissor.height);
        renderer.setScissorTest(true);
        this.fsQuad.material = this.pdMaterial;
        this.fsQuad.render(renderer);
        renderer.setScissorTest(false);
      }
    } finally {
      for (let i = 0; i < hiddenNow.length; i++) {
        hiddenNow[i]!.visible = true;
      }
      scene.overrideMaterial = prevOverride;
      scene.background = prevBg;
      scene.environment = prevEnv;
      renderer.shadowMap.enabled = prevShadowEnabled;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setScissorTest(false);
      renderer.setClearColor(savedClearColor, prevClearAlpha);
      renderer.autoClear = prevAutoClear;
    }
  }

  dispose(): void {
    this.normalRenderTarget.dispose();
    this.gtaoRenderTarget.dispose();
    this.pdRenderTarget.dispose();
    this.depthTexture.dispose();
    this.normalMaterial.dispose();
    this.gtaoMaterial.dispose();
    this.pdMaterial.dispose();
    this.gtaoNoiseTexture.dispose();
    this.pdNoiseTexture.dispose();
    this.fsQuad.dispose();
  }
}
