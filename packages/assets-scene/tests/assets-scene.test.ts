import fs from 'node:fs';
import path from 'node:path';
import { NodeIO, type Node as GltfNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { describe, expect, it } from 'vitest';

const DIST_DIR = path.resolve(import.meta.dirname, '../dist');

type Quat = [number, number, number, number];
type Vec3 = [number, number, number];

function quatMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function quatRotateVec(q: Quat, v: Vec3): Vec3 {
  const qv: Quat = [v[0], v[1], v[2], 0];
  const qi: Quat = [-q[0], -q[1], -q[2], q[3]];
  const res = quatMul(quatMul(q, qv), qi);
  return [res[0], res[1], res[2]];
}

function computeWorldRotation(node: GltfNode): Quat {
  const chain: GltfNode[] = [];
  let cur: GltfNode | null = node;
  while (cur) {
    chain.push(cur);
    cur = cur.getParentNode();
  }
  chain.reverse();
  let worldQuat: Quat = [0, 0, 0, 1];
  for (const item of chain) {
    worldQuat = quatMul(worldQuat, item.getRotation() as Quat);
  }
  return worldQuat;
}

describe('@bbk-cappuccino/assets-scene 2009 desk bundle', () => {
  it('validates optimized GLB, anchors, interactive nodes, lightmaps, and triangle budget', async () => {
    const glbPath = path.join(DIST_DIR, 'desk-2009.optimized.glb');
    const manifestPath = path.join(DIST_DIR, 'desk-manifest.json');
    expect(fs.existsSync(glbPath)).toBe(true);
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      manifestVersion: number;
      anchors: {
        phone: string;
        acrylicPanel: string;
        lampLight: string;
      };
      interactiveNodes: {
        lampSwitch: string;
        lampArmLower: string;
        lampHead: string;
        lampBulb: string;
        usbCable: string;
        headset: string;
        webcam: string;
        webcamLed: string;
        sdCases: string[];
        exteriorBackdrop: string;
        windowGlass: string;
      };
      lightmaps: Record<'day' | 'dusk' | 'night', string>;
      exteriorNightTexture: string;
    };

    expect(manifest.manifestVersion).toBe(1);
    for (const slot of ['day', 'dusk', 'night'] as const) {
      const lm = path.join(DIST_DIR, manifest.lightmaps[slot]);
      expect(fs.existsSync(lm)).toBe(true);
      expect(fs.statSync(lm).size).toBeGreaterThan(1000);
    }
    expect(fs.existsSync(path.join(DIST_DIR, manifest.exteriorNightTexture))).toBe(true);

    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const doc = await io.read(glbPath);

    const nodeNames = new Set(
      doc
        .getRoot()
        .listNodes()
        .map((n) => n.getName()),
    );
    expect(nodeNames.has('Root_Desk_2009')).toBe(true);
    expect(nodeNames.has(manifest.anchors.phone)).toBe(true);
    expect(nodeNames.has(manifest.anchors.acrylicPanel)).toBe(true);
    expect(nodeNames.has(manifest.anchors.lampLight)).toBe(true);

    // 校验 3D 磨砂亚克力控制立牌锚点朝向：+Y 竖直向上、+Z 垂直立牌表面朝向桌面正前方用户
    const panelAnchorNode = doc
      .getRoot()
      .listNodes()
      .find((n) => n.getName() === manifest.anchors.acrylicPanel);
    expect(panelAnchorNode).toBeDefined();
    const panelWorldQuat = computeWorldRotation(panelAnchorNode!);
    const panelUp = quatRotateVec(panelWorldQuat, [0, 1, 0]);
    const panelForward = quatRotateVec(panelWorldQuat, [0, 0, 1]);
    expect(panelUp[1]).toBeGreaterThan(0.85);
    expect(panelForward[2]).toBeGreaterThan(0.7);
    expect(nodeNames.has(manifest.interactiveNodes.lampSwitch)).toBe(true);
    expect(nodeNames.has(manifest.interactiveNodes.usbCable)).toBe(true);
    expect(nodeNames.has(manifest.interactiveNodes.headset)).toBe(true);
    expect(nodeNames.has(manifest.interactiveNodes.webcam)).toBe(true);
    for (const sdName of manifest.interactiveNodes.sdCases) {
      expect(nodeNames.has(sdName)).toBe(true);
    }

    const deskMesh = doc
      .getRoot()
      .listMeshes()
      .find((m) => m.getName().includes('Desk_Tabletop'));
    expect(deskMesh).toBeDefined();
    expect(deskMesh!.listPrimitives().some((p) => Boolean(p.getAttribute('TEXCOORD_1')))).toBe(true);

    let totalTris = 0;
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const idx = prim.getIndices();
        totalTris += idx
          ? Math.floor(idx.getCount() / 3)
          : Math.floor((prim.getAttribute('POSITION')?.getCount() ?? 0) / 3);
      }
    }
    expect(totalTris).toBeGreaterThan(500);
    expect(totalTris).toBeLessThanOrEqual(350_000);
    expect(fs.statSync(glbPath).size).toBeLessThanOrEqual(40 * 1024 * 1024);
  });
});
