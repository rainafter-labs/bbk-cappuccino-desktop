import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useStore } from '@react-three/fiber';
import { getSceneCoordinator } from '@/pipeline/renderCoordinator';
import type { LightingPreset } from '@/types';

export interface StudioBackdropProps {
  visible: boolean;
  lightingPreset: LightingPreset;
}

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = size / 2;
  const cy = size / 2;
  // Why: 机身底面直接贴地，接触阴影采用紧致深邃的底座内核 + 柔和向外羽化，呈现真实棚拍落地咬合感。
  const grad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.49);
  grad.addColorStop(0.0, 'rgba(20, 24, 32, 0.56)');
  grad.addColorStop(0.28, 'rgba(24, 29, 38, 0.32)');
  grad.addColorStop(0.62, 'rgba(30, 36, 46, 0.11)');
  grad.addColorStop(1.0, 'rgba(30, 36, 46, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const CYCLORAMA_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  #include <fog_pars_vertex>
  void main() {
    vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
    vWorldPos = worldPosition.xyz;
    vec4 mvPosition = viewMatrix * worldPosition;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const CYCLORAMA_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uPoolColor;
  uniform vec3 uHorizonColor;
  varying vec3 vWorldPos;
  #include <fog_pars_fragment>
  void main() {
    // Why: 使用中心柔和光池渐变 + 远距 FogExp2 无缝融合到 Studio_World 背景，
    // 彻底消除有限小块圆盘边缘及 RectAreaLight 平面截断产生的一切锐利直角边界。
    float dist = length( vWorldPos.xz );
    float poolMix = smoothstep( 0.05, 1.85, dist );
    vec3 col = mix( uPoolColor, uHorizonColor, poolMix );
    gl_FragColor = vec4( col, 1.0 );
    #include <fog_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * 无限延伸高级白棚无影地面（High-Key Soft Daylight Cyclorama）+ 真实投影接收层 + 贴地接触软影：
 * - `28 m × 28 m` 柔和自然白渐变地面配合 `FogExp2` 与地平线无缝融合，高明度通透且保留白机边缘层次
 * - 独立 `ShadowMaterial` 接收手机实时 PCF 柔和自然光投影，紧致接触软影贴合落地机身底部
 * - 相机仰视底部（`camera.y < -0.002`）时自动隐藏，避免遮挡底部接口检视
 */
export function StudioBackdrop({ visible, lightingPreset }: StudioBackdropProps) {
  const groupRef = useRef<THREE.Group>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const store = useStore();
  const isWarm = lightingPreset === 'warm';

  const cycloramaMaterial = useMemo(() => {
    const poolColor = new THREE.Color();
    const horizonColor = new THREE.Color();
    // Why: 在 AgX-MHC 色调映射下，线性 2.25..2.35 呈现高级白棚通透柔和的自然白光池（约 sRGB #eaecef），
    // 外围平滑过渡至 1.58..1.68 的极浅白雾地平线（约 sRGB #dfe2e6），兼顾白棚通透感与白机轮廓层次，且低于 Bloom 阈值避免背景溢光。
    if (isWarm) {
      poolColor.setRGB(2.35, 2.18, 1.96, THREE.LinearSRGBColorSpace);
      horizonColor.setRGB(1.68, 1.54, 1.36, THREE.LinearSRGBColorSpace);
    } else {
      poolColor.setRGB(2.25, 2.28, 2.33, THREE.LinearSRGBColorSpace);
      horizonColor.setRGB(1.58, 1.62, 1.68, THREE.LinearSRGBColorSpace);
    }

    return new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uPoolColor: { value: poolColor },
          uHorizonColor: { value: horizonColor },
        },
      ]),
      vertexShader: CYCLORAMA_VERTEX_SHADER,
      fragmentShader: CYCLORAMA_FRAGMENT_SHADER,
      fog: true,
      toneMapped: true,
      side: THREE.FrontSide,
    });
  }, [isWarm]);

  const castShadowReceiverMat = useMemo(
    () =>
      new THREE.ShadowMaterial({
        color: new THREE.Color(isWarm ? 0x2a221a : 0x1e2532),
        opacity: 0.14,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    [isWarm],
  );

  useEffect(() => {
    return () => {
      cycloramaMaterial.dispose();
      castShadowReceiverMat.dispose();
    };
  }, [cycloramaMaterial, castShadowReceiverMat]);

  useEffect(() => {
    const mat = shadowMatRef.current;
    const tex = createContactShadowTexture();
    if (mat && tex) {
      mat.map = tex;
      mat.needsUpdate = true;
      store.getState().invalidate();
    }
    return () => {
      if (mat) {
        mat.map = null;
        mat.needsUpdate = true;
      }
      tex?.dispose();
    };
  }, [store]);

  useEffect(() => {
    const { scene, invalidate } = store.getState();
    const coordinator = getSceneCoordinator(scene);
    if (groupRef.current) {
      groupRef.current.visible = visible;
    }
    coordinator.rebuildGtaoExcludeCache(scene);
    coordinator.markStageDirty(false);
    invalidate();
  }, [visible, store]);

  useFrame((state) => {
    const grp = groupRef.current;
    if (!grp) return;
    const shouldShow = visible && state.camera.position.y >= -0.002;
    if (grp.visible !== shouldShow) {
      grp.visible = shouldShow;
      getSceneCoordinator(state.scene).markStageDirty(false);
      state.invalidate();
    }
  });

  return (
    <group ref={groupRef} visible={visible}>
      <mesh
        position={[0, 0, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={cycloramaMaterial}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[28, 28]} />
      </mesh>

      <mesh
        position={[0, 0.0001, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={castShadowReceiverMat}
        renderOrder={1}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[4, 4]} />
      </mesh>

      <mesh
        position={[0, 0.0002, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[0.88, 0.44, 1]}
        renderOrder={2}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[0.105, 0.105]} />
        <meshBasicMaterial ref={shadowMatRef} transparent depthWrite={false} opacity={0.62} side={THREE.FrontSide} />
      </mesh>
    </group>
  );
}
