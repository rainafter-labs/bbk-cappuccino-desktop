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
  const grad = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.49);
  grad.addColorStop(0.0, 'rgba(3, 4, 7, 0.42)');
  grad.addColorStop(0.35, 'rgba(5, 7, 11, 0.24)');
  grad.addColorStop(0.7, 'rgba(8, 10, 14, 0.08)');
  grad.addColorStop(1.0, 'rgba(8, 10, 14, 0.0)');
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
 * 无限延伸摄影棚无影地面（Cyclorama）+ 真实投影接收层 + 悬浮接地柔影：
 * - `28 m × 28 m` 大尺度地面配合 `FogExp2` 与背景无痕融合，消除任何可见边缘与面光几何截断线
 * - 独立 `ShadowMaterial` 接收手机实时 PCF 投影，下方软影适配 1.6 cm 悬空高度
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
    if (isWarm) {
      poolColor.setRGB(0.118, 0.095, 0.076, THREE.LinearSRGBColorSpace);
      horizonColor.setRGB(0.088, 0.07, 0.056, THREE.LinearSRGBColorSpace);
    } else {
      poolColor.setRGB(0.104, 0.11, 0.12, THREE.LinearSRGBColorSpace);
      horizonColor.setRGB(0.076, 0.08, 0.087, THREE.LinearSRGBColorSpace);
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
        color: new THREE.Color(0x04060a),
        opacity: 0.2,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    [],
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
        position={[0, 0.0002, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        material={castShadowReceiverMat}
        renderOrder={1}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[4, 4]} />
      </mesh>

      <mesh
        position={[0, 0.0003, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[1.15, 0.65, 1]}
        renderOrder={2}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[0.16, 0.16]} />
        <meshBasicMaterial ref={shadowMatRef} transparent depthWrite={false} opacity={0.62} side={THREE.FrontSide} />
      </mesh>
    </group>
  );
}
