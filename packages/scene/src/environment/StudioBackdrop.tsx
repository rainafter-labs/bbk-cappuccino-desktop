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
  // Why: 机身底面紧贴地面，接触阴影采用紧致深邃的底座内核 + 柔和向外羽化，呈现真实棚拍落地咬合感。
  const grad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.49);
  grad.addColorStop(0.0, 'rgba(14, 18, 26, 0.62)');
  grad.addColorStop(0.28, 'rgba(18, 23, 32, 0.34)');
  grad.addColorStop(0.62, 'rgba(24, 30, 40, 0.11)');
  grad.addColorStop(1.0, 'rgba(24, 30, 40, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// Why: 将背景穹顶绘制在远裁剪面（z_ndc = 0.99999），实现任意机位下始终由四周向中心汇聚的丝滑商业棚拍渐变，
// 并加入微弱抖动彻底消除大面积平滑渐变上的 8-bit 色彩断层（banding）。
const SURROUND_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.99999, 1.0 );
  }
`;

const SURROUND_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCenterColor;
  uniform vec3 uMidColor;
  uniform vec3 uEdgeColor;
  uniform float uAspect;
  varying vec2 vUv;

  float studioDither( vec2 p ) {
    float n = fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    return ( n - 0.5 ) * ( 1.0 / 255.0 );
  }

  void main() {
    // 以机模视觉重心为光心，按视口宽高比做柔和椭圆校准，形成饱满自然的四周向中心径向光晕渐变
    vec2 delta = vUv - vec2( 0.5, 0.48 );
    vec2 scaled = vec2( delta.x * mix( 1.0, uAspect, 0.28 ), delta.y * 1.04 );
    float r = length( scaled );

    float midT = smoothstep( 0.08, 0.46, r );
    float edgeT = smoothstep( 0.30, 0.78, r );
    vec3 col = mix( uCenterColor, uMidColor, midT );
    col = mix( col, uEdgeColor, edgeT );

    // 顶部极边缘轻微压深，保留上方空间的棚拍包裹感而不压暗中心主体光晕
    float topShade = smoothstep( 0.68, 1.0, vUv.y );
    col *= mix( 1.0, 0.93, topShade );

    col += studioDither( gl_FragCoord.xy );
    gl_FragColor = vec4( max( col, vec3( 0.0 ) ), 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const FLOOR_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec4 vClipPos;
  void main() {
    vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
    vWorldPos = worldPosition.xyz;
    vec4 mvPosition = viewMatrix * worldPosition;
    vClipPos = projectionMatrix * mvPosition;
    gl_Position = vClipPos;
  }
`;

const FLOOR_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uPoolColor;
  uniform vec3 uMidFloorColor;
  uniform vec3 uOuterFloorColor;
  uniform float uAspect;
  varying vec3 vWorldPos;
  varying vec4 vClipPos;

  float floorDither( vec2 p ) {
    float n = fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    return ( n - 0.5 ) * ( 1.0 / 255.0 );
  }

  void main() {
    // Why: i518 机宽仅 5 cm、标准机位距 26 cm，故地面中心光池按真实物理尺度收敛在 0.02~0.28 m；
    // 同时叠加与背景穹顶呼应的屏幕四周径向衰减，使底角与侧缘平滑压暗、中心脚下呈现明亮清透的台面光池，
    // 在保持地面与背景墙清晰空间层次的同时实现全画面一致的四周向中心渐变。
    float dist = length( vWorldPos.xz );
    float innerT = smoothstep( 0.02, 0.24, dist );
    float outerT = smoothstep( 0.16, 0.78, dist );
    vec3 col = mix( uPoolColor, uMidFloorColor, innerT );
    col = mix( col, uOuterFloorColor, outerT );

    // 联动视口四周的径向暗角，确保底部左右两角与顶部边角呼应，形成完整的四周向中心渐变构图
    vec2 ndc = vClipPos.xy / max( vClipPos.w, 1e-4 );
    vec2 screenUv = ndc * 0.5 + 0.5;
    vec2 delta = screenUv - vec2( 0.5, 0.54 );
    vec2 scaled = vec2( delta.x * mix( 1.0, uAspect, 0.28 ), delta.y * 1.06 );
    float screenVignette = smoothstep( 0.18, 0.72, length( scaled ) );
    col = mix( col, uOuterFloorColor * 0.68, screenVignette * 0.90 );

    // 远距柔和羽化，在保持清晰可见的台面地平层次的同时消除硬质截断边界，且无需全局 FogExp2（避免雾气罩灰黑机）
    float edgeAlpha = 1.0 - smoothstep( 0.32, 1.48, dist );
    col += floorDither( gl_FragCoord.xy );
    gl_FragColor = vec4( max( col, vec3( 0.0 ) ), edgeAlpha );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * 四周向中心径向渐变商业棚拍舞台（Radial Studio Cyclorama）+ 分层台面光池 + 真实投影接收层 + 贴地接触软影：
 * - 远平面全屏渐变穹顶：任意视角下始终呈现四周柔和暗角向中心光晕汇聚的商业棚拍空间层次
 * - 独立台面光池层：以机身落点为中心向外衰减并与背景墙拉开明暗层次，兼顾底部左右边角的径向收暗与远距透明羽化
 * - 独立 `ShadowMaterial` 接收手机实时 PCF 柔和投影，紧致接触软影贴合落地机身底部
 * - 相机仰视底部（`camera.y < -0.002`）时自动隐藏台面与阴影，避免遮挡底部接口检视，渐变背景仍保持连续
 */
export function StudioBackdrop({ visible, lightingPreset }: StudioBackdropProps) {
  const floorGroupRef = useRef<THREE.Group>(null);
  const surroundMeshRef = useRef<THREE.Mesh>(null);
  const floorMeshRef = useRef<THREE.Mesh>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const store = useStore();
  const isWarm = lightingPreset === 'warm';

  const surroundMaterial = useMemo(() => {
    const centerColor = new THREE.Color();
    const midColor = new THREE.Color();
    const edgeColor = new THREE.Color();
    // Why: 在 AgX-MHC 曲线下，中心 1.55..1.65（约 sRGB #e0e3e7）与四周 0.30..0.38（约 sRGB #959ba5）拉开约 70 阶通透亮度差，
    // 兼顾明亮高级自然光白棚质感与鲜明流畅的四周向中心渐变层次。
    if (isWarm) {
      centerColor.setRGB(1.66, 1.54, 1.38, THREE.LinearSRGBColorSpace);
      midColor.setRGB(0.92, 0.84, 0.74, THREE.LinearSRGBColorSpace);
      edgeColor.setRGB(0.36, 0.31, 0.26, THREE.LinearSRGBColorSpace);
    } else {
      centerColor.setRGB(1.52, 1.57, 1.64, THREE.LinearSRGBColorSpace);
      midColor.setRGB(0.84, 0.88, 0.94, THREE.LinearSRGBColorSpace);
      edgeColor.setRGB(0.3, 0.33, 0.38, THREE.LinearSRGBColorSpace);
    }

    return new THREE.ShaderMaterial({
      uniforms: {
        uCenterColor: { value: centerColor },
        uMidColor: { value: midColor },
        uEdgeColor: { value: edgeColor },
        uAspect: { value: 16 / 10 },
      },
      vertexShader: SURROUND_VERTEX_SHADER,
      fragmentShader: SURROUND_FRAGMENT_SHADER,
      depthTest: true,
      depthWrite: false,
      fog: false,
      toneMapped: true,
      side: THREE.FrontSide,
    });
  }, [isWarm]);

  const floorMaterial = useMemo(() => {
    const poolColor = new THREE.Color();
    const midFloorColor = new THREE.Color();
    const outerFloorColor = new THREE.Color();
    // Why: 台面中心光池线性 2.25..2.35（AgX 约 sRGB #e9ebee）高于后方背景墙，
    // 向外衰减至 1.12（#d4d7dd）与 0.36（#a2a8b2），令中心台面与四周边角、后方渐变背景墙清晰分层。
    if (isWarm) {
      poolColor.setRGB(2.34, 2.18, 1.98, THREE.LinearSRGBColorSpace);
      midFloorColor.setRGB(1.22, 1.11, 0.98, THREE.LinearSRGBColorSpace);
      outerFloorColor.setRGB(0.42, 0.37, 0.31, THREE.LinearSRGBColorSpace);
    } else {
      poolColor.setRGB(2.22, 2.26, 2.32, THREE.LinearSRGBColorSpace);
      midFloorColor.setRGB(1.12, 1.16, 1.22, THREE.LinearSRGBColorSpace);
      outerFloorColor.setRGB(0.36, 0.39, 0.44, THREE.LinearSRGBColorSpace);
    }

    return new THREE.ShaderMaterial({
      uniforms: {
        uPoolColor: { value: poolColor },
        uMidFloorColor: { value: midFloorColor },
        uOuterFloorColor: { value: outerFloorColor },
        uAspect: { value: 16 / 10 },
      },
      vertexShader: FLOOR_VERTEX_SHADER,
      fragmentShader: FLOOR_FRAGMENT_SHADER,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
      toneMapped: true,
      side: THREE.FrontSide,
    });
  }, [isWarm]);

  const castShadowReceiverMat = useMemo(
    () =>
      new THREE.ShadowMaterial({
        color: new THREE.Color(isWarm ? 0x241d15 : 0x161c26),
        opacity: 0.21,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    [isWarm],
  );

  useEffect(() => {
    return () => {
      surroundMaterial.dispose();
      floorMaterial.dispose();
      castShadowReceiverMat.dispose();
    };
  }, [surroundMaterial, floorMaterial, castShadowReceiverMat]);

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
    if (floorGroupRef.current) {
      floorGroupRef.current.visible = visible;
    }
    coordinator.rebuildGtaoExcludeCache(scene);
    coordinator.markStageDirty(false);
    invalidate();
  }, [visible, store]);

  useFrame((state) => {
    const aspect = state.size.height > 0 ? state.size.width / state.size.height : 16 / 10;
    const sMat = surroundMeshRef.current?.material;
    if (sMat instanceof THREE.ShaderMaterial && sMat.uniforms.uAspect && sMat.uniforms.uAspect.value !== aspect) {
      sMat.uniforms.uAspect.value = aspect;
    }
    const fMat = floorMeshRef.current?.material;
    if (fMat instanceof THREE.ShaderMaterial && fMat.uniforms.uAspect && fMat.uniforms.uAspect.value !== aspect) {
      fMat.uniforms.uAspect.value = aspect;
    }
    const grp = floorGroupRef.current;
    if (!grp) return;
    const shouldShow = visible && state.camera.position.y >= -0.002;
    if (grp.visible !== shouldShow) {
      grp.visible = shouldShow;
      getSceneCoordinator(state.scene).markStageDirty(false);
      state.invalidate();
    }
  });

  return (
    <>
      <mesh
        ref={surroundMeshRef}
        material={surroundMaterial}
        frustumCulled={false}
        renderOrder={-100}
        userData={{ bbkExcludeFromGtao: true }}
      >
        <planeGeometry args={[2, 2]} />
      </mesh>

      <group ref={floorGroupRef} visible={visible}>
        <mesh
          ref={floorMeshRef}
          position={[0, 0, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={floorMaterial}
          renderOrder={-50}
          userData={{ bbkExcludeFromGtao: true }}
        >
          <planeGeometry args={[6, 6]} />
        </mesh>

        <mesh
          position={[0, 0.0001, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          material={castShadowReceiverMat}
          renderOrder={-49}
          userData={{ bbkExcludeFromGtao: true }}
        >
          <planeGeometry args={[4, 4]} />
        </mesh>

        <mesh
          position={[0, 0.0002, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[0.88, 0.44, 1]}
          renderOrder={-48}
          userData={{ bbkExcludeFromGtao: true }}
        >
          <planeGeometry args={[0.105, 0.105]} />
          <meshBasicMaterial ref={shadowMatRef} transparent depthWrite={false} opacity={0.68} side={THREE.FrontSide} />
        </mesh>
      </group>
    </>
  );
}
