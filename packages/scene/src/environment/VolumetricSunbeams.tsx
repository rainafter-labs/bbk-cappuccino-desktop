import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { QualityTier } from '@/materials/i518Materials';

export interface VolumetricSunbeamsProps {
  quality: QualityTier;
  opacity: number;
  sunColor: string;
}

const BEAM_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying float vViewAngle;

void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vec3 viewNormal = normalize(normalMatrix * normal);
  vec3 viewDir = normalize(-mvPos.xyz);
  vViewAngle = abs(dot(viewNormal, viewDir));
  gl_Position = projectionMatrix * mvPos;
}
`;

const BEAM_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying float vViewAngle;

void main() {
  // 边缘羽化 + 沿光柱纵向衰减，模拟 15:30 窗口柔和丁达尔空气散射
  float edgeX = smoothstep(0.0, 0.28, vUv.x) * (1.0 - smoothstep(0.72, 1.0, vUv.x));
  float lengthFade = pow(max(0.0, 1.0 - vUv.y), 1.35) * smoothstep(0.0, 0.14, vUv.y);
  float shimmer = 0.88 + 0.12 * sin(vUv.x * 11.0 + uTime * 0.35 + vUv.y * 5.0);
  float fresnelSoft = smoothstep(0.12, 0.85, vViewAngle);
  float alpha = edgeX * lengthFade * shimmer * fresnelSoft * uOpacity;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

const BEAM_SPECS: ReadonlyArray<{
  pos: [number, number, number];
  rot: [number, number, number];
  size: [number, number];
}> = [
  { pos: [-0.14, 0.34, -0.14], rot: [0.88, 0.24, -0.18], size: [0.42, 0.96] },
  { pos: [0.12, 0.33, -0.11], rot: [0.86, -0.18, -0.14], size: [0.38, 0.92] },
  { pos: [0.02, 0.31, -0.09], rot: [0.92, 0.05, 0.12], size: [0.32, 0.86] },
];

interface SunbeamSheetProps {
  pos: [number, number, number];
  rot: [number, number, number];
  size: [number, number];
  sunColor: string;
  opacityValue: number;
  visible: boolean;
}

function SunbeamSheet({ pos, rot, size, sunColor, opacityValue, visible }: SunbeamSheetProps) {
  const { invalidate } = useThree();
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const accumRef = useRef(0);

  const initialUniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color('#ffffff') },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    }),
    [],
  );

  useEffect(() => {
    const mat = matRef.current;
    if (!mat) return;
    if (mat.uniforms.uColor) (mat.uniforms.uColor.value as THREE.Color).set(sunColor);
    if (mat.uniforms.uOpacity) mat.uniforms.uOpacity.value = opacityValue;
    invalidate();
  }, [sunColor, opacityValue, invalidate]);

  useFrame((state, delta) => {
    if (!visible) return;
    accumRef.current += delta;
    if (accumRef.current < 1 / 18) return;
    accumRef.current = 0;
    const mat = matRef.current;
    if (mat?.uniforms.uTime) {
      mat.uniforms.uTime.value = state.clock.elapsedTime;
    }
  });

  return (
    <mesh position={pos} rotation={rot} renderOrder={2} userData={{ bbkExcludeFromGtao: true }}>
      <planeGeometry args={size} />
      <shaderMaterial
        ref={matRef}
        vertexShader={BEAM_VERTEX_SHADER}
        fragmentShader={BEAM_FRAGMENT_SHADER}
        uniforms={initialUniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/**
 * 下午 13:30–17:45 窗口丁达尔体积光柱与缓慢漂浮空气微粒。
 * // Why: 使用 3 片加性薄片 ShaderMaterial + 轻量 Points，禁用 `depthWrite` 并豁免 GTAO，以极低像素开销还原靠窗日光束。
 */
export function VolumetricSunbeams({ quality, opacity, sunColor }: VolumetricSunbeamsProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const accumDeltaRef = useRef(0);

  const visible = quality !== 'low' && opacity > 0.02;
  const beamAlpha = opacity * (quality === 'ultra' ? 0.17 : 0.13);

  const dustData = useMemo(() => {
    const count = 64;
    const basePositions = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const seedA = Math.sin(i * 12.9898) * 43758.5453;
      const seedB = Math.sin(i * 78.233) * 29341.123;
      const seedC = Math.sin(i * 39.425) * 18423.817;
      const rx = seedA - Math.floor(seedA);
      const ry = seedB - Math.floor(seedB);
      const rz = seedC - Math.floor(seedC);
      const x = -0.35 + rx * 0.72;
      const y = 0.05 + ry * 0.48;
      const z = -0.36 + rz * 0.56;
      basePositions[i * 3] = x;
      basePositions[i * 3 + 1] = y;
      basePositions[i * 3 + 2] = z;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return { count, basePositions, geo };
  }, []);

  useEffect(() => {
    return () => {
      dustData.geo.dispose();
    };
  }, [dustData]);

  useFrame((state, delta) => {
    if (!visible || quality !== 'ultra' || !pointsRef.current) return;
    accumDeltaRef.current += delta;
    if (accumDeltaRef.current < 1 / 18) return;
    accumDeltaRef.current = 0;

    const t = state.clock.elapsedTime;
    const attr = dustData.geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < dustData.count; i++) {
      const bx = dustData.basePositions[i * 3]!;
      const by = dustData.basePositions[i * 3 + 1]!;
      const bz = dustData.basePositions[i * 3 + 2]!;
      attr.setXYZ(
        i,
        bx + Math.sin(t * 0.45 + i) * 0.012,
        by + Math.cos(t * 0.32 + i * 0.7) * 0.01,
        bz + Math.sin(t * 0.28 + i * 1.3) * 0.012,
      );
    }
    attr.needsUpdate = true;
    state.invalidate();
  });

  if (!visible) {
    return null;
  }

  return (
    <group userData={{ bbkExcludeFromGtao: true }}>
      {BEAM_SPECS.map((spec, idx) => (
        <SunbeamSheet
          key={idx}
          pos={spec.pos}
          rot={spec.rot}
          size={spec.size}
          sunColor={sunColor}
          opacityValue={beamAlpha}
          visible={visible}
        />
      ))}

      {quality === 'ultra' && (
        <points ref={pointsRef} geometry={dustData.geo} userData={{ bbkExcludeFromGtao: true }}>
          <pointsMaterial
            color="#fff0cc"
            size={0.0042}
            transparent
            opacity={opacity * 0.55}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      )}
    </group>
  );
}
