import { sourceInfo } from './resolver.mjs';
/**
 * Blender 模型上游同步模块：负责校验与同步 BBK i518 Web 发布包及许可证元数据。
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  REPO_ROOT,
  VENDOR_DIR,
  copyDirRecursive,
  downloadToFile,
  normalizeSha256Spec,
  readJsonFile,
  satisfiesManifestCaret,
  sha256File,
} from './utils.mjs';

/** 校验 Blender Web 资产目录的必需文件、许可证目录以及 manifestVersion 约束 */
export async function verifyBlenderDist(distDir, manifestRange) {
  const requiredFiles = ['i518.glb', 'manifest.json', 'LICENSE', 'ATTRIBUTION.md'];
  for (const rel of requiredFiles) {
    const full = path.join(distDir, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required blender web artifact file: ${full}`);
    }
  }
  const licensesDir = path.join(distDir, 'LICENSES');
  if (!fs.existsSync(licensesDir)) {
    throw new Error(`Missing LICENSES directory in blender web artifact: ${licensesDir}`);
  }
  const manifest = await readJsonFile(path.join(distDir, 'manifest.json'));
  if (!satisfiesManifestCaret(manifest.manifestVersion, manifestRange)) {
    throw new Error(`Blender manifestVersion ${manifest.manifestVersion} does not satisfy ${manifestRange}`);
  }
  return manifest;
}

/** 从本地 Blender 仓库的 `dist/web` 复制并校验资产 */
export async function syncBlenderLocal(blenderCfg, localPath) {
  const resolvedRoot = path.resolve(REPO_ROOT, localPath);
  const srcDist = path.join(resolvedRoot, 'dist', 'web');
  const manifest = await verifyBlenderDist(srcDist, blenderCfg.manifest);
  if (!manifest.assetVersion || manifest.blendSha256 !== (await sha256File(path.join(resolvedRoot, 'i518.blend'))))
    throw new Error('Blender export is stale, re-export i518.blend');
  const destDist = path.join(VENDOR_DIR, 'blender', 'i518');
  await fsp.rm(destDist, { recursive: true, force: true });
  await copyDirRecursive(srcDist, destDist);
  return {
    mode: 'local',
    ...sourceInfo(resolvedRoot),
    repo: blenderCfg.repo,
    version: manifest.assetVersion ?? blenderCfg.version,
    manifestVersion: manifest.manifestVersion,
    manifestRange: blenderCfg.manifest,
    localPath: path.relative(REPO_ROOT, resolvedRoot),
    distDir: path.relative(REPO_ROOT, destDist),
    sourceCommit: manifest.sourceCommit ?? null,
    blendSha256: manifest.blendSha256 ?? null,
  };
}

/** 从 GitHub Release 下载 Blender Web 压缩包，校验 SHA-256 后解压至 `vendor/blender/i518` */
export async function syncBlenderRemote(blenderCfg) {
  const expectedSha = normalizeSha256Spec(blenderCfg.artifact);
  const tag = blenderCfg.git_tag ?? `v${blenderCfg.version}`;
  const zipName = `bbk-i518-web-${blenderCfg.version}.zip`;
  const downloadUrl = `https://github.com/${blenderCfg.repo}/releases/download/${tag}/${zipName}`;

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bbk-bld-'));
  try {
    const zipPath = path.join(tmpDir, zipName);
    console.log(`[upstreams] Downloading ${downloadUrl}`);
    await downloadToFile(downloadUrl, zipPath);
    const actualSha = await sha256File(zipPath);
    if (actualSha !== expectedSha) {
      throw new Error(`Blender archive SHA-256 mismatch: got ${actualSha}, expected ${expectedSha}`);
    }

    const extractDir = path.join(tmpDir, 'extracted');
    await fsp.mkdir(extractDir, { recursive: true });
    // Why: 使用 Python 内置 zipfile 解压可跨 Linux/macOS/Windows 运行，避免额外依赖系统 unzip 工具。
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-m', 'zipfile', '-e', zipPath, extractDir], {
      stdio: 'inherit',
    });
    const manifest = await verifyBlenderDist(extractDir, blenderCfg.manifest);
    if (manifest.assetVersion !== blenderCfg.version || manifest.manifestVersion !== blenderCfg.manifestVersion)
      throw new Error('Blender release metadata mismatch');
    const destDist = path.join(VENDOR_DIR, 'blender', 'i518');
    await fsp.rm(destDist, { recursive: true, force: true });
    await copyDirRecursive(extractDir, destDist);

    return {
      mode: 'remote',
      commit: blenderCfg.commit,
      repo: blenderCfg.repo,
      version: manifest.assetVersion ?? blenderCfg.version,
      manifestVersion: manifest.manifestVersion,
      manifestRange: blenderCfg.manifest,
      localPath: null,
      distDir: path.relative(REPO_ROOT, destDist),
      sourceCommit: manifest.sourceCommit ?? null,
      blendSha256: manifest.blendSha256 ?? null,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}
