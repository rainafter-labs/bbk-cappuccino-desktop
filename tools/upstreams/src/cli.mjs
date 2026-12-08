#!/usr/bin/env node
/**
 * 上游制品与本地源码同步命令行入口（实现契约 #1/#2/#3 拉取、SHA-256 校验与本地覆盖链接）。
 */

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
} from './utils.mjs';

async function cmdFetch(args) {
  const forceRemote = args.includes('--remote');
  const upstreams = await readTomlIfExists(UPSTREAMS_TOML);
  if (!upstreams) throw new Error(`Missing ${UPSTREAMS_TOML}`);
  const local = forceRemote ? null : await readTomlIfExists(LOCAL_TOML);
  const triple = detectTargetTriple();

  await fsp.mkdir(VENDOR_DIR, { recursive: true });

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
  };
  await fsp.writeFile(
    path.join(VENDOR_DIR, 'upstreams.resolved.json'),
    `${JSON.stringify(resolved, null, 2)}\n`,
    'utf8',
  );
  console.log(
    `[upstreams] fetch ok: emulator=${emuInfo.mode} (${emuInfo.fixturesCount} fixtures, protocol ${emuInfo.protocol}), blender=${bldInfo.mode} (v${bldInfo.version}, manifest v${bldInfo.manifestVersion})`,
  );
}

async function cmdVerify() {
  const upstreams = await readTomlIfExists(UPSTREAMS_TOML);
  if (!upstreams) throw new Error(`Missing ${UPSTREAMS_TOML}`);
  const resolvedPath = path.join(VENDOR_DIR, 'upstreams.resolved.json');
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Missing ${resolvedPath}; run 'pnpm upstreams:fetch' first.`);
  }
  const resolved = await readJsonFile(resolvedPath);

  const fixturesDir = path.join(VENDOR_DIR, 'emulator', 'fixtures', 'v1');
  const { manifest: fixturesManifest } = await verifyFixturesDir(fixturesDir, upstreams.emulator.protocol);

  const blenderDir = path.join(VENDOR_DIR, 'blender', 'i518');
  const blenderManifest = await verifyBlenderDist(blenderDir, upstreams.blender.manifest);

  console.log(
    `[upstreams] verify ok: ${fixturesManifest.fixtures.length} protocol fixtures verified, blender i518 v${blenderManifest.assetVersion} (manifest v${blenderManifest.manifestVersion}) verified [mode=${resolved.emulator.mode}/${resolved.blender.mode}]`,
  );
}

async function cmdLink(args) {
  let emuPath = '../qemu';
  let bldPath = '../model/BBK-i518';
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
  const resolvedPath = path.join(VENDOR_DIR, 'upstreams.resolved.json');
  const resolved = fs.existsSync(resolvedPath) ? await readJsonFile(resolvedPath) : null;
  console.log(
    JSON.stringify(
      {
        targetTriple: detectTargetTriple(),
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
  if (cmd === 'fetch') return cmdFetch(rest);
  if (cmd === 'verify') return cmdVerify();
  if (cmd === 'link') return cmdLink(rest);
  if (cmd === 'info') return cmdInfo();
  console.error('Usage: bbk-upstreams <fetch [--remote] | verify | link [--emulator path] [--blender path] | info>');
  process.exitCode = 2;
}

main().catch((err) => {
  console.error(`[upstreams] ERROR: ${err.message}`);
  process.exitCode = 1;
});
