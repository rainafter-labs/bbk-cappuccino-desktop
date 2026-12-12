import { sourceInfo } from './resolver.mjs';
/**
 * 模拟器上游同步模块：负责本地联调与远端 Release 侧载进程制品及协议金标样本的拉取与 SHA-256 校验。
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  REPO_ROOT,
  VENDOR_DIR,
  downloadToFile,
  normalizeSha256Spec,
  readJsonFile,
  readTomlIfExists,
  satisfiesProtocolCaret,
  sha256File,
} from './utils.mjs';

/**
 * 校验目录中的协议 v1 金标样本清单与全部 `.bin` 文件的精确字节长度及 SHA-256。
 */
export async function verifyFixturesDir(dir, protocolRange) {
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing protocol fixtures manifest: ${manifestPath}`);
  }
  const manifest = await readJsonFile(manifestPath);
  if (!satisfiesProtocolCaret(manifest.protocol_version, protocolRange)) {
    throw new Error(`Protocol fixtures version ${manifest.protocol_version} does not satisfy ${protocolRange}`);
  }
  if (!Array.isArray(manifest.fixtures) || manifest.fixtures.length === 0) {
    throw new Error(`Protocol fixtures manifest contains no entries: ${manifestPath}`);
  }

  for (const item of manifest.fixtures) {
    const filePath = path.join(dir, item.filename);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing fixture binary: ${filePath}`);
    }
    const stat = await fsp.stat(filePath);
    if (stat.size !== item.size) {
      throw new Error(`Fixture size mismatch for ${item.filename}: got ${stat.size}, expected ${item.size}`);
    }
    const digest = await sha256File(filePath);
    if (digest !== String(item.sha256).toLowerCase()) {
      throw new Error(`Fixture SHA-256 mismatch for ${item.filename}: got ${digest}, expected ${item.sha256}`);
    }
  }
  return { manifest, manifestPath };
}

/** 验证并将协议金标样本复制进 `vendor/emulator/fixtures/v1` */
export async function verifyAndCopyFixtures(srcDir, destDir, protocolRange) {
  const { manifest, manifestPath } = await verifyFixturesDir(srcDir, protocolRange);

  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  await fsp.copyFile(manifestPath, path.join(destDir, 'manifest.json'));

  for (const item of manifest.fixtures) {
    await fsp.copyFile(path.join(srcDir, item.filename), path.join(destDir, item.filename));
  }
  return manifest;
}

/** 从本地 `upstreams.local.toml` 指定的模拟器源码目录同步协议版本与金标样本 */
export async function syncEmulatorLocal(emulatorCfg, localPath) {
  const resolvedRoot = path.resolve(REPO_ROOT, localPath);
  if (!fs.existsSync(resolvedRoot)) {
    throw new Error(`Local emulator directory does not exist: ${resolvedRoot}`);
  }
  const protocolPy = path.join(resolvedRoot, 'src', 'mtk6235', 'server', 'protocol.py');
  if (!fs.existsSync(protocolPy)) {
    throw new Error(`Missing emulator server protocol.py at ${protocolPy}`);
  }
  const protocolPyText = await fsp.readFile(protocolPy, 'utf8');
  const verMatch = protocolPyText.match(/PROTOCOL_VERSION\s*=\s*["']([^"']+)["']/);
  if (!verMatch) {
    throw new Error(`Unable to read PROTOCOL_VERSION from ${protocolPy}`);
  }
  const actualProtocol = verMatch[1];
  if (!satisfiesProtocolCaret(actualProtocol, emulatorCfg.protocol)) {
    throw new Error(`Local emulator protocol ${actualProtocol} does not satisfy ${emulatorCfg.protocol}`);
  }

  const srcFixtures = path.join(resolvedRoot, 'tests', 'fixtures', 'protocol', 'v1');
  const destFixtures = path.join(VENDOR_DIR, 'emulator', 'fixtures', 'v1');
  const fixturesManifest = await verifyAndCopyFixtures(srcFixtures, destFixtures, emulatorCfg.protocol);

  const srcProtoDoc = path.join(resolvedRoot, 'docs', 'protocol', 'README.md');
  if (fs.existsSync(srcProtoDoc)) {
    await fsp.copyFile(srcProtoDoc, path.join(VENDOR_DIR, 'emulator', 'protocol.README.md'));
  }

  return {
    mode: 'local',
    repo: emulatorCfg.repo,
    version: (await readTomlIfExists(path.join(resolvedRoot, 'pyproject.toml'))).project.version,
    ...sourceInfo(resolvedRoot),
    protocol: actualProtocol,
    protocolRange: emulatorCfg.protocol,
    localPath: path.relative(REPO_ROOT, resolvedRoot),
    fixturesDir: path.relative(REPO_ROOT, destFixtures),
    fixturesCount: fixturesManifest.fixtures.length,
    sidecarDir: null,
  };
}

/** 从 GitHub Release 拉取预编译 sidecar 归档、校验 SHA-256 并同步对应 tag 的协议样本 */
export async function syncEmulatorRemote(emulatorCfg, triple) {
  const expectedSpec = emulatorCfg.artifacts?.[triple];
  if (!expectedSpec) {
    throw new Error(`No emulator artifact hash configured for target ${triple}`);
  }
  const expectedSha = normalizeSha256Spec(expectedSpec);
  const tag = emulatorCfg.git_tag ?? `v${emulatorCfg.version}`;
  const archiveName = `mtk6235-sidecar-${emulatorCfg.version}-${triple}.tar.zst`;
  const downloadUrl = `https://github.com/${emulatorCfg.repo}/releases/download/${tag}/${archiveName}`;

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'bbk-emu-'));
  try {
    const archivePath = path.join(tmpDir, archiveName);
    console.log(`[upstreams] Downloading ${downloadUrl}`);
    await downloadToFile(downloadUrl, archivePath);
    const actualSha = await sha256File(archivePath);
    if (actualSha !== expectedSha) {
      throw new Error(`Emulator archive SHA-256 mismatch: got ${actualSha}, expected ${expectedSha}`);
    }

    const sidecarDest = path.join(VENDOR_DIR, 'emulator', 'sidecar', triple);
    await fsp.rm(sidecarDest, { recursive: true, force: true });
    await fsp.mkdir(sidecarDest, { recursive: true });
    // Why: Windows 与 macOS 自带的 tar 不保证支持 GNU --zstd，使用 Python 3.14 的内置解压器。
    if (process.platform === 'linux') {
      execFileSync('tar', ['--zstd', '-xf', archivePath, '-C', sidecarDest], { stdio: 'inherit' });
    } else {
      execFileSync(
        process.platform === 'win32' ? 'python' : 'python3',
        ['-m', 'tarfile', '-e', archivePath, sidecarDest, '--filter', 'data'],
        { stdio: 'inherit' },
      );
    }

    // 校验 sidecar.json 协议版本声明
    const metaCandidates = await fsp.readdir(sidecarDest, { recursive: true });
    const metaRel = metaCandidates.find((f) => String(f).endsWith('sidecar.json'));
    if (!metaRel) {
      throw new Error(`Extracted emulator sidecar missing sidecar.json in ${sidecarDest}`);
    }
    const sidecarMeta = await readJsonFile(path.join(sidecarDest, String(metaRel)));
    if (
      sidecarMeta.target_triple !== triple ||
      sidecarMeta.version !== emulatorCfg.version ||
      sidecarMeta.protocol !== emulatorCfg.protocolVersion
    )
      throw new Error('Sidecar release metadata mismatch');
    if (!satisfiesProtocolCaret(sidecarMeta.protocol, emulatorCfg.protocol)) {
      throw new Error(`Sidecar protocol ${sidecarMeta.protocol} does not satisfy ${emulatorCfg.protocol}`);
    }

    // 拉取对应 Release tag 下的 v1 协议金标样本
    const rawBase = `https://raw.githubusercontent.com/${emulatorCfg.repo}/${emulatorCfg.commit}/tests/fixtures/protocol/v1`;
    const tmpFixtures = path.join(tmpDir, 'fixtures');
    await fsp.mkdir(tmpFixtures, { recursive: true });
    await downloadToFile(`${rawBase}/manifest.json`, path.join(tmpFixtures, 'manifest.json'));
    if ('sha256:' + (await sha256File(path.join(tmpFixtures, 'manifest.json'))) !== emulatorCfg.fixtures)
      throw new Error('Fixture manifest digest mismatch');
    const manifest = await readJsonFile(path.join(tmpFixtures, 'manifest.json'));
    for (const item of manifest.fixtures) {
      if (!/^[a-zA-Z0-9_-]+\.bin$/.test(item.filename)) throw new Error('Invalid fixture filename');
      await downloadToFile(`${rawBase}/${item.filename}`, path.join(tmpFixtures, item.filename));
    }
    const destFixtures = path.join(VENDOR_DIR, 'emulator', 'fixtures', 'v1');
    await verifyAndCopyFixtures(tmpFixtures, destFixtures, emulatorCfg.protocol);

    return {
      mode: 'remote',
      commit: emulatorCfg.commit,
      repo: emulatorCfg.repo,
      version: emulatorCfg.version,
      protocol: sidecarMeta.protocol,
      protocolRange: emulatorCfg.protocol,
      localPath: null,
      fixturesDir: path.relative(REPO_ROOT, destFixtures),
      fixturesCount: manifest.fixtures.length,
      sidecarDir: path.relative(REPO_ROOT, sidecarDest),
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}
