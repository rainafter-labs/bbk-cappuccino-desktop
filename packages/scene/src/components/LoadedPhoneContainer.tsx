import { useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { validateI518Manifest } from '@bbk-cappuccino/device-i518';
import { PhoneModelRig } from '@/components/PhoneModelRig';
import type { PhoneBenchSceneProps } from '@/types';

/**
 * 异步加载 Meshopt 压缩后的 GLB 资产并校验 manifest，完成后渲染 `PhoneModelRig`。
 */
export function LoadedPhoneContainer(props: PhoneBenchSceneProps) {
  const { glbUrl, manifest, onLoadError } = props;
  const [gltfRoot, setGltfRoot] = useState<THREE.Group | null>(null);
  const { invalidate } = useThree();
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
        setGltfRoot(gltf.scene);
        invalidate();
      } catch (err) {
        if (!cancelled) onLoadErrorRef.current?.(err as Error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [glbUrl, manifest, invalidate]);

  if (!gltfRoot) {
    return null;
  }

  return <PhoneModelRig {...props} gltfRoot={gltfRoot} />;
}
