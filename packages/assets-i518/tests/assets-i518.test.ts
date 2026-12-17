import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { describe, expect, it } from 'vitest';
import {
  expandVariantManifest,
  I518_REQUIRED_ANCHORS,
  I518_REQUIRED_KEY_IDS,
  validateI518Manifest,
} from '@bbk-cappuccino/device-i518';

const DIST_DIR = path.resolve(import.meta.dirname, '../dist');

describe('@bbk-cappuccino/assets-i518 optimized GLB contract', () => {
  it('preserves both variants, 32 key nodes/baseNodes, screen, 10 anchors, and UV2 CreviceAO', async () => {
    const glbPath = path.join(DIST_DIR, 'i518.optimized.glb');
    const manifestPath = path.join(DIST_DIR, 'manifest.json');
    expect(fs.existsSync(glbPath)).toBe(true);
    expect(fs.existsSync(manifestPath)).toBe(true);
    expect(fs.existsSync(path.join(DIST_DIR, 'ATTRIBUTION.md'))).toBe(true);
    expect(fs.existsSync(path.join(DIST_DIR, 'LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(DIST_DIR, 'LICENSES'))).toBe(true);

    const manifest = validateI518Manifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));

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
    const matNames = new Set(
      doc
        .getRoot()
        .listMaterials()
        .map((m) => m.getName()),
    );

    for (const variant of ['White', 'Black'] as const) {
      const exp = expandVariantManifest(manifest, variant);
      expect(nodeNames.has(exp.rootNode)).toBe(true);
      for (const k of I518_REQUIRED_KEY_IDS) {
        expect(nodeNames.has(exp.keys[k].node)).toBe(true);
        expect(nodeNames.has(exp.keys[k].baseNode)).toBe(true);
      }
      expect(nodeNames.has(exp.screen.node)).toBe(true);
      expect(matNames.has(exp.screen.material)).toBe(true);
      for (const a of I518_REQUIRED_ANCHORS) {
        expect(nodeNames.has(exp.anchors[a])).toBe(true);
      }
    }

    // 校验默认为无损 PNG 贴图（回退 B8 恢复金属 TrimRim 粗糙度贴图后双版本均为 34 张，不引入 basis_transcoder）
    const hasB7 = manifest.assetVersion !== '1.0.0';
    const textures = doc.getRoot().listTextures();
    expect(textures.length).toBe(34);
    for (const tex of textures) {
      expect(tex.getMimeType()).toBe('image/png');
    }

    // Why: 本地模型可与已发布资产共用版本号，按实际输入核对具名材质及镜组绑定。
    const source = await io.read(path.resolve(import.meta.dirname, '../../../vendor/blender/i518/i518.glb'));
    const sourceMaterials = source
      .getRoot()
      .listMaterials()
      .map((m) => m.getName());
    expect(matNames).toEqual(new Set(sourceMaterials));
    expect(matNames.size).toBeGreaterThanOrEqual(hasB7 ? 49 : 47);

    // B7 + B8 回退契约校验：双版本 FrontTrimRim 均恢复金属 TrimRim；1.0.1+ 保留 B7 ScreenInnerBezel 绑定 ScreenBezel
    const nodesByName = new Map(
      doc
        .getRoot()
        .listNodes()
        .map((n) => [n.getName(), n]),
    );
    for (const node of source.getRoot().listNodes()) {
      if (!node.getName().includes('_Cam') || !node.getMesh()) continue;
      const optimized = nodesByName.get(node.getName())?.getMesh();
      expect(optimized?.listPrimitives().map((p) => p.getMaterial()?.getName())).toEqual(
        node
          .getMesh()
          ?.listPrimitives()
          .map((p) => p.getMaterial()?.getName()),
      );
    }
    const matches = (['White', 'Black'] as const).map((variant) => ({
      rimMat: nodesByName.get(`i518_${variant}_FrontTrimRim`)?.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName(),
      bezelMat: nodesByName
        .get(`i518_${variant}_ScreenInnerBezel`)
        ?.getMesh()
        ?.listPrimitives()[0]
        ?.getMaterial()
        ?.getName(),
      expectedRim: `M_i518_${variant}_TrimRim`,
      expectedBezel: hasB7 ? `M_i518_${variant}_ScreenBezel` : undefined,
    }));
    expect(matches.map((m) => [m.rimMat, m.bezelMat])).toEqual(matches.map((m) => [m.expectedRim, m.expectedBezel]));

    // 先筛选含 occlusionTexture 的图元再统一断言 TEXCOORD_1 完整留存
    const aoPrims = doc
      .getRoot()
      .listMeshes()
      .flatMap((mesh) => mesh.listPrimitives())
      .filter((prim) => Boolean(prim.getMaterial()?.getOcclusionTexture()));
    expect(aoPrims.length).toBeGreaterThan(0);
    for (const prim of aoPrims) {
      expect(prim.getAttribute('TEXCOORD_1')).not.toBeNull();
    }
  });
});
