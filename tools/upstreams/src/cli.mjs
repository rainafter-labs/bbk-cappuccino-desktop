#!/usr/bin/env node
/**
 * 上游制品与本地源码同步命令行入口（实现契约 #1/#2/#3 拉取、SHA-256 校验与本地覆盖链接）。
 */

import { resolveLock, sourceInfo, validateLock } from './resolver.mjs';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { syncBlenderLocal, syncBlenderRemote, verifyBlenderDist } from './blender.mjs';
import { syncEmulatorLocal, syncEmulatorRemote, verifyFixturesDir } from './emulator.mjs';
import {
  LOCAL_EXAMPLE_TOML,
  LOCAL_TOML,
  REPO_ROOT,
  UPSTREAMS_TOML,
  VENDOR_DIR,
  detectTargetTriple,
  readJsonFile,
  readTomlIfExists,
  sha256File,
} from './utils.mjs';

// Why: 每个宿主只更新自己的解析结果，打包时再复制为单目标清单。
const targetDir = path.join(VENDOR_DIR, 'targets', detectTargetTriple());
const targetManifest = path.join(targetDir, 'upstreams.resolved.json');
const targetLock = path.join(targetDir, 'release.lock.json');

function manifestRoot() {
  return fs.existsSync(targetDir) ? targetDir : VENDOR_DIR;
}

async function cmdFetch(args) {
  const lockPath = process.env.BBK_RELEASE_LOCK;
  const forceRemote = args.includes('--remote') || Boolean(lockPath);
  let upstreams = await readTomlIfExists(UPSTREAMS_TOML);
  if (!upstreams) throw new Error(`Missing ${UPSTREAMS_TOML}`);
  const local = forceRemote ? null : await readTomlIfExists(LOCAL_TOML);
  const triple = detectTargetTriple();

  await fsp.mkdir(targetDir, { recursive: true });

  await fsp.rm(targetManifest, { force: true });
  if (!local?.emulator?.path || !local?.blender?.path) {
    const lock = lockPath ? await readJsonFile(lockPath) : await resolveLock(upstreams);
    upstreams = validateLock(upstreams, lock, sourceInfo(REPO_ROOT).commit);
    await fsp.writeFile(targetLock, JSON.stringify(lock, null, 2) + '\n');
  } else {
    await fsp.rm(targetLock, { force: true });
  }
  const emuInfo = local?.emulator?.path
    ? await syncEmulatorLocal(upstreams.emulator, local.emulator.path)
    : await syncEmulatorRemote(upstreams.emulator, triple);

  const bldInfo = local?.blender?.path
    ? await syncBlenderLocal(upstreams.blender, local.blender.path)
    : await syncBlenderRemote(upstreams.blender);

  const resolved = {
    resolvedAt: new Date().toISOString(),
    targetTriple: triple,
    emulator: emuInfo,
    blender: bldInfo,
    fixturesManifestSha256: await sha256File(path.join(VENDOR_DIR, 'emulator', 'fixtures', 'v1', 'manifest.json')),
  };
  await fsp.writeFile(targetManifest, `${JSON.stringify(resolved, null, 2)}\n`, 'utf8');
  console.log(
    `[upstreams] fetch ok: emulator=${emuInfo.mode} (${emuInfo.fixturesCount} fixtures, protocol ${emuInfo.protocol}), blender=${bldInfo.mode} (v${bldInfo.version}, manifest v${bldInfo.manifestVersion})`,
  );
}

async function cmdVerify() {
  const upstreams = await readTomlIfExists(UPSTREAMS_TOML);
  if (!upstreams) throw new Error(`Missing ${UPSTREAMS_TOML}`);
  const resolvedPath = path.join(manifestRoot(), 'upstreams.resolved.json');
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Missing ${resolvedPath}; run 'pnpm upstreams:fetch' first.`);
  }
  const resolved = await readJsonFile(resolvedPath);

  if (resolved.targetTriple !== detectTargetTriple()) throw new Error('Wrong target triple');
  for (const kind of ['emulator', 'blender']) {
    const item = resolved[kind];
    if (item.repo !== upstreams[kind].repo) throw new Error('Unexpected upstream repo');
    if (item.mode === 'local' && sourceInfo(path.resolve(REPO_ROOT, item.localPath)).commit !== item.commit)
      throw new Error('Local checkout changed, run fetch');
  }
  if (resolved.emulator.mode === 'remote' || resolved.blender.mode === 'remote') {
    const lock = validateLock(
      upstreams,
      await readJsonFile(path.join(manifestRoot(), 'release.lock.json')),
      sourceInfo(REPO_ROOT).commit,
    );
    for (const kind of ['emulator', 'blender']) {
      const item = resolved[kind];
      if (item.mode === 'remote' && (item.commit !== lock[kind].commit || item.version !== lock[kind].version))
        throw new Error('Lock mismatch');
    }
  }
  const fixturesDir = path.join(VENDOR_DIR, 'emulator', 'fixtures', 'v1');
  const { manifest: fixturesManifest, manifestPath } = await verifyFixturesDir(
    fixturesDir,
    upstreams.emulator.protocol,
  );
  if (resolved.fixturesManifestSha256 && (await sha256File(manifestPath)) !== resolved.fixturesManifestSha256)
    throw new Error('共享协议样本已改变，请重新同步当前目标');

  const blenderDir = path.join(VENDOR_DIR, 'blender', 'i518');
  const blenderManifest = await verifyBlenderDist(blenderDir, upstreams.blender.manifest);
  if (
    blenderManifest.assetVersion !== resolved.blender.version ||
    blenderManifest.blendSha256 !== resolved.blender.blendSha256
  )
    throw new Error('共享模型与当前目标清单不一致，请重新同步');

  console.log(
    `[upstreams] verify ok: ${fixturesManifest.fixtures.length} protocol fixtures verified, blender i518 v${blenderManifest.assetVersion} (manifest v${blenderManifest.manifestVersion}) verified [mode=${resolved.emulator.mode}/${resolved.blender.mode}]`,
  );
}

async function cmdLink(args) {
  let emuPath = '../emulator';
  let bldPath = '../blender';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--emulator' && args[i + 1]) emuPath = args[++i];
    if (args[i] === '--blender' && args[i + 1]) bldPath = args[++i];
  }
  const content = `[emulator]\npath = ${JSON.stringify(emuPath)}\n\n[blender]\npath = ${JSON.stringify(bldPath)}\n`;
  await fsp.writeFile(LOCAL_TOML, content, 'utf8');
  console.log(`[upstreams] wrote ${path.relative(REPO_ROOT, LOCAL_TOML)}`);
}

async function cmdInfo() {
  const upstreams = await readTomlIfExists(UPSTREAMS_TOML);
  const local = await readTomlIfExists(LOCAL_TOML);
  const resolvedPath = path.join(manifestRoot(), 'upstreams.resolved.json');
  const resolved = fs.existsSync(resolvedPath) ? await readJsonFile(resolvedPath) : null;
  console.log(
    JSON.stringify(
      {
        targetTriple: detectTargetTriple(),
        manifestRoot: manifestRoot(),
        upstreams,
        localOverride: local,
        hasExample: fs.existsSync(LOCAL_EXAMPLE_TOML),
        resolved,
      },
      null,
      2,
    ),
  );
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'resolve') {
    if (rest.length !== 1) throw new Error('resolve requires an output path');
    const lock = await resolveLock(await readTomlIfExists(UPSTREAMS_TOML));
    await fsp.writeFile(rest[0], JSON.stringify(lock, null, 2) + '\n', { flag: 'wx' });
    console.log('Locked', lock.emulator.version, lock.blender.version);
    return;
  }
  if (cmd === 'fetch') return cmdFetch(rest);
  if (cmd === 'verify') return cmdVerify();
  if (cmd === 'link') return cmdLink(rest);
  if (cmd === 'info') return cmdInfo();
  console.error(
    'Usage: bbk-upstreams <resolve file | fetch [--remote] | verify | link [--emulator path] [--blender path] | info>',
  );
  process.exitCode = 2;
}

main().catch((err) => {
  console.error(`[upstreams] ERROR: ${err.message}`);
  process.exitCode = 1;
});
