import { useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { validateI518Manifest } from '@bbk-cappuccino/device-i518';
import { hideUnpreparedPhoneRoot } from '@/components/phoneModelInit';
import { PhoneModelRig, type PhoneModelRigProps } from '@/components/PhoneModelRig';

export type LoadedPhoneContainerProps = Omit<PhoneModelRigProps, 'gltfRoot'> & {
  glbUrl: string;
};

/**
 * 异步加载 Meshopt 压缩后的 GLB 资产并校验 manifest，完成后渲染 `PhoneModelRig`。
 */
export function LoadedPhoneContainer(props: LoadedPhoneContainerProps) {
  const { glbUrl, manifest, onLoadError } = props;
  const [gltfRoot, setGltfRoot] = useState<THREE.Group | null>(null);
  const onLoadErrorRef = useRef(onLoadError);

  useEffect(() => {
    onLoadErrorRef.current = onLoadError;
  }, [onLoadError]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await MeshoptDecoder.ready;
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        const gltf = await loader.loadAsync(glbUrl);
        if (cancelled) return;
        validateI518Manifest(manifest);
        // Why: 先隐藏未校准的原始 GLB 且不提前 invalidate，交由 PhoneModelRig 在 useLayoutEffect 完成校准与变体隔离后再显形重绘。
        hideUnpreparedPhoneRoot(gltf.scene);
        setGltfRoot(gltf.scene);
      } catch (err) {
        if (!cancelled) onLoadErrorRef.current?.(err as Error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [glbUrl, manifest]);

  if (!gltfRoot) {
    return null;
  }

  return <PhoneModelRig {...props} gltfRoot={gltfRoot} />;
}
