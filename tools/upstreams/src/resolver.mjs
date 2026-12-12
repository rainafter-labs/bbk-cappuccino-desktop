import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import semver from 'semver';
import { REPO_ROOT, satisfiesManifestCaret, satisfiesProtocolCaret, sha256Buffer } from './utils.mjs';

export const targets = [
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
  'x86_64-apple-darwin',
  'aarch64-apple-darwin',
  'x86_64-pc-windows-msvc',
];
const digest = /^sha256:[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;

export function sourceInfo(dir) {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  return { commit: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain')) };
}

async function request(url) {
  const headers = {};
  if (url.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN)
    headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + url);
  return response;
}

async function api(repo, endpoint) {
  return (await request('https://api.github.com/repos/' + repo + '/' + endpoint)).json();
}

export function candidates(kind, policy, releases, pin) {
  const result = [];
  for (const release of releases) {
    const tag = release.tag_name;
    const version = semver.valid(tag);
    if (
      release.draft ||
      release.prerelease ||
      !version ||
      tag !== 'v' + version ||
      semver.prerelease(version) ||
      !semver.satisfies(version, policy.version) ||
      (pin && pin !== version)
    )
      continue;
    const assets = new Map(release.assets.map((a) => [a.name, a.digest]));
    const item = { repo: policy.repo, version, git_tag: tag };
    if (kind === 'emulator') {
      item.artifacts = Object.fromEntries(
        targets.map((t) => [t, assets.get('mtk6235-sidecar-' + version + '-' + t + '.tar.zst')]),
      );
      if (targets.some((t) => !digest.test(item.artifacts[t]))) continue;
    } else {
      item.artifact = assets.get('bbk-i518-web-' + version + '.zip');
      if (!digest.test(item.artifact)) continue;
    }
    result.push(item);
  }
  return result.sort((a, b) => semver.rcompare(a.version, b.version));
}

async function readAssetManifest(item) {
  const url =
    'https://github.com/' + item.repo + '/releases/download/' + item.git_tag + '/bbk-i518-web-' + item.version + '.zip';
  const bytes = Buffer.from(await (await request(url)).arrayBuffer());
  if ('sha256:' + sha256Buffer(bytes) !== item.artifact) throw new Error('Blender SHA256 mismatch');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bbk-manifest-'));
  try {
    const file = path.join(dir, 'asset.zip');
    await fs.writeFile(file, bytes);
    return JSON.parse(
      execFileSync(process.platform === 'win32' ? 'python' : 'python3', [
        '-c',
        'import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("manifest.json"))',
        file,
      ]),
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function resolveOne(kind, policy, pin) {
  const releases = [];
  for (let page = 1; ; page++) {
    const batch = await api(policy.repo, 'releases?per_page=100&page=' + page);
    releases.push(...batch);
    if (batch.length < 100) break;
  }
  for (const item of candidates(kind, policy, releases, pin)) {
    item.commit = (await api(item.repo, 'commits/' + item.git_tag)).sha;
    if (kind === 'emulator') {
      // Why: 固定到提交，防止不同平台在标签移动后使用不同的协议样本。
      const url =
        'https://raw.githubusercontent.com/' +
        item.repo +
        '/' +
        item.commit +
        '/tests/fixtures/protocol/v1/manifest.json';
      const data = Buffer.from(await (await request(url)).arrayBuffer());
      item.protocolVersion = JSON.parse(data).protocol_version;
      item.fixtures = 'sha256:' + sha256Buffer(data);
      if (!satisfiesProtocolCaret(item.protocolVersion, policy.protocol)) continue;
    } else {
      const manifest = await readAssetManifest(item);
      item.manifestVersion = manifest.manifestVersion;
      if (manifest.assetVersion !== item.version || !satisfiesManifestCaret(item.manifestVersion, policy.manifest))
        continue;
    }
    return item;
  }
  throw new Error('No compatible complete release: ' + policy.repo + ' ' + (pin || policy.version));
}

export function validateLock(policy, lock, desktopCommit) {
  if (lock.schema !== 1 || !commit.test(lock.desktop?.commit) || lock.desktop.commit !== desktopCommit)
    throw new Error('Desktop commit mismatch or invalid lock schema');
  for (const kind of ['emulator', 'blender']) {
    const item = lock[kind],
      rule = policy[kind];
    if (
      !item ||
      item.repo !== rule.repo ||
      !commit.test(item.commit) ||
      !semver.valid(item.version) ||
      item.git_tag !== 'v' + item.version ||
      !semver.satisfies(item.version, rule.version)
    )
      throw new Error('Invalid locked ' + kind);
  }
  const { emulator, blender } = lock;
  if (
    !digest.test(blender.artifact) ||
    !digest.test(emulator.fixtures) ||
    targets.some((t) => !digest.test(emulator.artifacts?.[t])) ||
    !satisfiesManifestCaret(blender.manifestVersion, policy.blender.manifest) ||
    !satisfiesProtocolCaret(emulator.protocolVersion, policy.emulator.protocol)
  )
    throw new Error('Invalid locked contract or digest');
  return {
    emulator: { ...emulator, protocol: policy.emulator.protocol },
    blender: { ...blender, manifest: policy.blender.manifest },
  };
}

export async function resolveLock(policy) {
  const desktop = sourceInfo(REPO_ROOT);
  const [emulator, blender] = await Promise.all([
    resolveOne('emulator', policy.emulator, process.env.BBK_EMULATOR_VERSION),
    resolveOne('blender', policy.blender, process.env.BBK_BLENDER_VERSION),
  ]);
  const lock = { schema: 1, desktop, emulator, blender };
  validateLock(policy, lock, desktop.commit);
  return lock;
}
