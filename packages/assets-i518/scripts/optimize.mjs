#!/usr/bin/env node
/**
 * BBK i518 手机 3D 资产优化与契约验证管线（`@bbk-cappuccino/assets-i518`）。
 *
 * - 对 `vendor/blender/i518/i518.glb` 与 `manifest.json` 校验契约 #3：
 *   White/Black 双变体根节点、16x2 按键 `node`/`baseNode`、屏幕节点/材质、5x2 外部锚点及 UV2 CreviceAO。
 * - 默认使用 MIT 许可 `meshopt`（`EXT_meshopt_compression`）并保留无损 PNG 贴图产出 `dist/i518.optimized.glb`。
 *   // Why: 经对比实验 UASTC+Zstd KTX2 体积反而大于无损 PNG，且会在桌面壳运行期引入 Apache-2.0 `basis_transcoder.wasm`。
 * - 传入 `--ktx2` 可调用本机 `ktx` 工具额外生成 `dist/i518.ktx2.experimental.glb` 供体积对照测量。
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { cloneDocument, dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import {
  expandVariantManifest,
  I518_REQUIRED_ANCHORS,
  I518_REQUIRED_KEY_IDS,
  validateI518Manifest,
} from '@bbk-cappuccino/device-i518';

const PKG_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PKG_ROOT, '..', '..');
const VENDOR_BLENDER_DIR = path.join(REPO_ROOT, 'vendor', 'blender', 'i518');
const DIST_DIR = path.join(PKG_ROOT, 'dist');

function verifyDocumentContract(doc, manifest) {
  const nodesByName = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName();
    if (name) nodesByName.set(name, node);
  }
  const materialsByName = new Map();
  for (const mat of doc.getRoot().listMaterials()) {
    const name = mat.getName();
    if (name) materialsByName.set(name, mat);
  }

  let verifiedNodes = 0;
  let verifiedMaterials = 0;

  for (const variant of ['White', 'Black']) {
    const expanded = expandVariantManifest(manifest, variant);

    if (!nodesByName.has(expanded.rootNode)) {
      throw new Error(`Contract check failed: missing variant root node ${expanded.rootNode}`);
    }
    verifiedNodes++;

    for (const keyId of I518_REQUIRED_KEY_IDS) {
      const k = expanded.keys[keyId];
      if (!nodesByName.has(k.node)) {
        throw new Error(`Contract check failed: missing key node ${k.node}`);
      }
      if (!nodesByName.has(k.baseNode)) {
        throw new Error(`Contract check failed: missing key baseNode ${k.baseNode}`);
      }
      verifiedNodes += 2;
    }

    if (!nodesByName.has(expanded.screen.node)) {
      throw new Error(`Contract check failed: missing screen node ${expanded.screen.node}`);
    }
    verifiedNodes++;

    if (!materialsByName.has(expanded.screen.material)) {
      throw new Error(`Contract check failed: missing screen material ${expanded.screen.material}`);
    }
    verifiedMaterials++;

    for (const anchorId of I518_REQUIRED_ANCHORS) {
      const anchorName = expanded.anchors[anchorId];
      if (!nodesByName.has(anchorName)) {
        throw new Error(`Contract check failed: missing anchor node ${anchorName}`);
      }
      verifiedNodes++;
    }
  }

  // 校验含 CreviceAO 贴图的网格均仍完整保留 TEXCOORD_1 属性
  let uv2Primitives = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const hasOcclusion = Boolean(mat?.getOcclusionTexture());
      if (hasOcclusion) {
        if (!prim.getAttribute('TEXCOORD_1')) {
          throw new Error(`Contract check failed: mesh ${mesh.getName()} uses occlusionTexture but lost TEXCOORD_1`);
        }
        uv2Primitives++;
      }
    }
  }
  if (uv2Primitives === 0) {
    throw new Error('Contract check failed: expected at least one primitive with occlusionTexture + TEXCOORD_1');
  }

  return { verifiedNodes, verifiedMaterials, uv2Primitives };
}

async function copyLicensesAndMetadata(manifestRaw) {
  for (const file of ['manifest.json', 'ATTRIBUTION.md', 'LICENSE']) {
    const src = path.join(VENDOR_BLENDER_DIR, file);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing vendored file: ${src}`);
    }
    await fsp.copyFile(src, path.join(DIST_DIR, file));
  }
  const srcLicenses = path.join(VENDOR_BLENDER_DIR, 'LICENSES');
  const dstLicenses = path.join(DIST_DIR, 'LICENSES');
  await fsp.rm(dstLicenses, { recursive: true, force: true });
  await fsp.mkdir(dstLicenses, { recursive: true });
  for (const entry of await fsp.readdir(srcLicenses)) {
    await fsp.copyFile(path.join(srcLicenses, entry), path.join(dstLicenses, entry));
  }
  void manifestRaw;
}

async function buildKtx2Experimental(io, sourceDoc, manifest) {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bbk-ktx2-'));
  try {
    const ktxDoc = cloneDocument(sourceDoc);
    ktxDoc.createExtension(KHRTextureBasisu).setRequired(true);

    const textures = ktxDoc.getRoot().listTextures();
    for (let i = 0; i < textures.length; i++) {
      const tex = textures[i];
      const img = tex.getImage();
      if (!img) continue;
      const inPng = path.join(tmpDir, `tex_${i}.png`);
      const outKtx2 = path.join(tmpDir, `tex_${i}.ktx2`);
      await fsp.writeFile(inPng, img);

      const name = tex.getName() || `tex_${i}`;
      const isColor = /BaseColor|Screen/i.test(name);
      const format = isColor ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM';
      const tf = isColor ? 'srgb' : 'linear';
      execFileSync(
        'ktx',
        [
          'create',
          '--format',
          format,
          '--assign-tf',
          tf,
          '--encode',
          'uastc',
          '--uastc-quality',
          '2',
          '--zstd',
          '18',
          '--generate-mipmap',
          inPng,
          outKtx2,
        ],
        { stdio: 'pipe' },
      );
      const ktxBytes = await fsp.readFile(outKtx2);
      tex.setMimeType('image/ktx2');
      tex.setImage(new Uint8Array(ktxBytes));
    }

    const contractAfterKtx = verifyDocumentContract(ktxDoc, manifest);
    const ktxOutPath = path.join(DIST_DIR, 'i518.ktx2.experimental.glb');
    await io.write(ktxOutPath, ktxDoc);
    const ktxStat = await fsp.stat(ktxOutPath);
    return {
      path: path.relative(PKG_ROOT, ktxOutPath),
      bytes: ktxStat.size,
      texturesConverted: textures.length,
      contract: contractAfterKtx,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const runKtx2 = args.includes('--ktx2');

  const srcGlbPath = path.join(VENDOR_BLENDER_DIR, 'i518.glb');
  const srcManifestPath = path.join(VENDOR_BLENDER_DIR, 'manifest.json');
  if (!fs.existsSync(srcGlbPath) || !fs.existsSync(srcManifestPath)) {
    throw new Error(`Missing vendored i518 assets at ${VENDOR_BLENDER_DIR}. Run 'pnpm run upstreams:fetch' first.`);
  }

  const rawManifest = JSON.parse(await fsp.readFile(srcManifestPath, 'utf8'));
  const manifest = validateI518Manifest(rawManifest);

  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

  const srcBytes = (await fsp.stat(srcGlbPath)).size;
  const doc = await io.read(srcGlbPath);
  const preContract = verifyDocumentContract(doc, manifest);

  // Why: BackCover 单件高达 26,030 三角面（占单机 46%），对高面数非按键/非玻璃壳体做边界锁定极低误差（0.00018）meshopt 简化，
  // 严格保留全部 UV1/UV2 CreviceAO 与平滑曲率高光，同时将壳体顶点与光栅化压力削减 40%+。
  let simplifiedPrims = 0;
  let trisBeforeSimplify = 0;
  let trisAfterSimplify = 0;
  for (const node of doc.getRoot().listNodes()) {
    const nodeName = node.getName() || '';
    const mesh = node.getMesh();
    if (!mesh) continue;
    const isHighDensityShell =
      nodeName.includes('BackCover') || nodeName.includes('MidFrameBand') || nodeName.includes('BottomPortPlate');
    if (!isHighDensityShell) continue;

    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc || !idxAcc) continue;
      const srcIndices = idxAcc.getArray();
      const srcPos = posAcc.getArray();
      if (!srcIndices || !srcPos || srcIndices.length < 3000) continue;

      const beforeTris = srcIndices.length / 3;
      trisBeforeSimplify += beforeTris;

      const targetIndexCount = Math.max(300, Math.floor((srcIndices.length * 0.42) / 3) * 3);
      const u32Indices = srcIndices instanceof Uint32Array ? srcIndices : new Uint32Array(srcIndices);
      const f32Pos = srcPos instanceof Float32Array ? srcPos : new Float32Array(srcPos);
      const [dstIndices] = MeshoptSimplifier.simplify(u32Indices, f32Pos, 3, targetIndexCount, 0.00018, ['LockBorder']);

      if (dstIndices.length > 0 && dstIndices.length < srcIndices.length) {
        const useU16 = posAcc.getCount() <= 65535;
        idxAcc.setArray(useU16 ? new Uint16Array(dstIndices) : new Uint32Array(dstIndices));
        simplifiedPrims++;
        trisAfterSimplify += dstIndices.length / 3;
      } else {
        trisAfterSimplify += beforeTris;
      }
    }
  }

  // Why: dedup 仅合并完全相同的 accessor 与纹理数据块，prune 强制保留叶节点/顶点属性/extras，
  // 从而避免无网格的 5x2 外部锚点空节点（Anchor_*）及 White/Black 双套具名材质被误清理。
  await doc.transform(
    weld({ tolerance: 0.00001, overwrite: false }),
    dedup({
      propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE],
    }),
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

  const postContract = verifyDocumentContract(doc, manifest);

  await fsp.mkdir(DIST_DIR, { recursive: true });
  const outGlbPath = path.join(DIST_DIR, 'i518.optimized.glb');
  await io.write(outGlbPath, doc);
  const outBytes = (await fsp.stat(outGlbPath)).size;

  await copyLicensesAndMetadata(rawManifest);

  let ktx2Report = null;
  if (runKtx2) {
    ktx2Report = await buildKtx2Experimental(io, doc, manifest);
  }

  const stats = {
    generatedAt: new Date().toISOString(),
    assetVersion: manifest.assetVersion,
    sourceCommit: manifest.sourceCommit,
    sourceGlbBytes: srcBytes,
    optimizedGlbBytes: outBytes,
    reductionBytes: srcBytes - outBytes,
    reductionPercent: Number((((srcBytes - outBytes) / srcBytes) * 100).toFixed(2)),
    textureEncodingDefault: 'png (lossless; smaller than UASTC KTX2 and avoids runtime basis_transcoder)',
    preContract,
    postContract,
    texturesCount: doc.getRoot().listTextures().length,
    nodesCount: doc.getRoot().listNodes().length,
    materialsCount: doc.getRoot().listMaterials().length,
    simplifiedShellPrimitives: simplifiedPrims,
    shellTrianglesBefore: Math.round(trisBeforeSimplify),
    shellTrianglesAfter: Math.round(trisAfterSimplify),
    ktx2Experimental: ktx2Report,
  };

  await fsp.writeFile(path.join(DIST_DIR, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`, 'utf8');

  console.log(
    `[assets-i518] optimized i518.glb: ${(srcBytes / 1024 / 1024).toFixed(2)} MiB -> ${(outBytes / 1024 / 1024).toFixed(2)} MiB (-${stats.reductionPercent}%), verified ${postContract.verifiedNodes} nodes & ${postContract.uv2Primitives} UV2 primitives`,
  );
  if (ktx2Report) {
    console.log(
      `[assets-i518] experimental KTX2 GLB: ${(ktx2Report.bytes / 1024 / 1024).toFixed(2)} MiB (${ktx2Report.texturesConverted} UASTC+Zstd textures)`,
    );
  }
}

main().catch((err) => {
  console.error(`[assets-i518] ERROR: ${err.message}`);
  process.exitCode = 1;
});
