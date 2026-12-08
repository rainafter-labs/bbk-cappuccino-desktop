#!/usr/bin/env node
/**
 * 2009 靠窗书桌场景资产构建与 meshopt 优化管线（`@bbk-cappuccino/assets-scene`）。
 *
 * - 调用 Blender 5.3 执行 `scripts/build_desk_scene.py` 生成原始 GLB、三套 Lightmap 与清单；
 * - 使用 `@gltf-transform/core` + `meshopt` 压缩，校验全部交互节点、锚点、TEXCOORD_1 与三角面/体积预算。
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const PKG_ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(PKG_ROOT, 'dist');
const BLENDER_BIN = process.env.BLENDER_BIN || 'blender';

const MAX_TRIANGLES = 350_000;
const MAX_GLB_BYTES = 40 * 1024 * 1024;

function countDocTriangles(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      if (idx) {
        tris += Math.floor(idx.getCount() / 3);
      } else {
        const pos = prim.getAttribute('POSITION');
        if (pos) tris += Math.floor(pos.getCount() / 3);
      }
    }
  }
  return tris;
}

function verifySceneContract(doc, manifest) {
  const nodes = new Set(
    doc
      .getRoot()
      .listNodes()
      .map((n) => n.getName()),
  );
  const requiredNodes = [
    'Root_Desk_2009',
    manifest.anchors.phone,
    manifest.anchors.acrylicPanel,
    manifest.anchors.lampLight,
    manifest.interactiveNodes.lampSwitch,
    manifest.interactiveNodes.lampArmLower,
    manifest.interactiveNodes.lampHead,
    manifest.interactiveNodes.lampBulb,
    manifest.interactiveNodes.usbCable,
    manifest.interactiveNodes.headset,
    manifest.interactiveNodes.webcam,
    manifest.interactiveNodes.webcamLed,
    manifest.interactiveNodes.exteriorBackdrop,
    manifest.interactiveNodes.windowGlass,
    ...manifest.interactiveNodes.sdCases,
  ];
  for (const name of requiredNodes) {
    if (!nodes.has(name)) {
      throw new Error(`Missing required desk scene node: ${name}`);
    }
  }

  const deskMesh = doc
    .getRoot()
    .listMeshes()
    .find((m) => m.getName().includes('Desk_Tabletop'));
  if (!deskMesh) {
    throw new Error('Missing Desk_Tabletop mesh');
  }
  const hasLightmapUv = deskMesh.listPrimitives().some((p) => Boolean(p.getAttribute('TEXCOORD_1')));
  if (!hasLightmapUv) {
    throw new Error('Desk_Tabletop lost TEXCOORD_1 (UVMap_Lightmap)');
  }
}

async function main() {
  const skipBlender = process.argv.includes('--optimize-only');
  const scriptPath = path.join(PKG_ROOT, 'scripts', 'build_desk_scene.py');
  if (!skipBlender) {
    // Why: 主机旧版 Pascal 显卡不受 CUDA 13.5 / Blender 5.3 支持，显式屏蔽 CUDA_VISIBLE_DEVICES 确保稳定走 Cycles CPU 烘焙。
    execFileSync(BLENDER_BIN, ['-b', '--python-exit-code', '1', '--python', scriptPath], {
      stdio: 'inherit',
      env: { ...process.env, CUDA_VISIBLE_DEVICES: '' },
    });
  }

  const rawGlbPath = path.join(DIST_DIR, 'desk-2009.raw.glb');
  const outGlbPath = path.join(DIST_DIR, 'desk-2009.optimized.glb');
  const manifestPath = path.join(DIST_DIR, 'desk-manifest.json');
  if (!fs.existsSync(rawGlbPath) || !fs.existsSync(manifestPath)) {
    throw new Error(`Missing raw scene outputs in ${DIST_DIR}`);
  }

  const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
  for (const slot of ['day', 'dusk', 'night']) {
    const lmPath = path.join(DIST_DIR, manifest.lightmaps[slot]);
    if (!fs.existsSync(lmPath)) {
      throw new Error(`Missing baked lightmap: ${lmPath}`);
    }
  }
  if (!fs.existsSync(path.join(DIST_DIR, manifest.exteriorNightTexture))) {
    throw new Error(`Missing exterior night texture: ${manifest.exteriorNightTexture}`);
  }

  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  const doc = await io.read(rawGlbPath);
  verifySceneContract(doc, manifest);

  await doc.transform(
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
    prune({
      keepLeaves: true,
      keepAttributes: true,
      keepExtras: true,
      propertyTypes: [PropertyType.ACCESSOR, PropertyType.BUFFER, PropertyType.TEXTURE],
    }),
    meshopt({
      encoder: MeshoptEncoder,
      level: 'medium',
      quantizationVolume: 'mesh',
      quantizePosition: 16,
      quantizeNormal: 12,
      quantizeTexcoord: 14,
    }),
  );

  verifySceneContract(doc, manifest);
  const tris = countDocTriangles(doc);
  if (tris > MAX_TRIANGLES) {
    throw new Error(`Desk scene triangle count ${tris} exceeds budget ${MAX_TRIANGLES}`);
  }

  await io.write(outGlbPath, doc);
  const outBytes = (await fsp.stat(outGlbPath)).size;
  if (outBytes > MAX_GLB_BYTES) {
    throw new Error(`Desk scene GLB ${outBytes} bytes exceeds budget ${MAX_GLB_BYTES}`);
  }

  await fsp.rm(rawGlbPath, { force: true });
  console.log(`[assets-scene] Built desk-2009.optimized.glb (${outBytes} bytes, ${tris} tris)`);
}

await main();
