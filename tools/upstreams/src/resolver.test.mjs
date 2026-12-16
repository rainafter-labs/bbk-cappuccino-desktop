import assert from 'node:assert/strict';
import test from 'node:test';
import { candidates, targets, validateLock } from './resolver.mjs';
import { detectTargetTriple, readTomlIfExists, UPSTREAMS_TOML } from './utils.mjs';

const policy = await readTomlIfExists(UPSTREAMS_TOML);
const sha = 'sha256:' + 'a'.repeat(64);
const commit = '1'.repeat(40);
function release(version) {
  return {
    tag_name: 'v' + version,
    assets: targets.map((t) => ({ name: 'mtk6235-sidecar-' + version + '-' + t + '.tar.zst', digest: sha })),
  };
}

test('按语义版本降序选择，跳过不兼容、未发布、平台不全或缺摘要的版本', () => {
  const missing = release('0.2.11');
  missing.assets.pop();
  const invalid = release('0.2.12');
  invalid.assets[0].digest = null;
  const releases = [
    release('0.3.0'),
    release('0.2.9'),
    release('0.2.10'),
    release('0.2.13-beta.1'),
    missing,
    invalid,
    { ...release('0.2.14'), draft: true },
    { ...release('0.2.15'), prerelease: true },
  ];
  const select = (pin) => candidates('emulator', policy.emulator, releases, pin).map((x) => x.version);
  assert.deepEqual(select(), ['0.2.10', '0.2.9']);
  assert.deepEqual(select('0.2.9'), ['0.2.9']);
  assert.deepEqual(select('0.3.0'), []);
});
test('重放锁文件必须匹配桌面提交、仓库、版本、五平台摘要和两项契约', () => {
  const [emulator] = candidates('emulator', policy.emulator, [release('0.2.6')]);
  const [blender] = candidates('blender', policy.blender, [
    { tag_name: 'v1.0.1', assets: [{ name: 'bbk-i518-web-1.0.1.zip', digest: sha }] },
  ]);
  const lock = {
    schema: 1,
    desktop: { commit },
    emulator: { ...emulator, commit, fixtures: sha, protocolVersion: '1.0' },
    blender: { ...blender, commit, manifestVersion: 1 },
  };
  assert.equal(validateLock(policy, lock, commit).emulator.version, '0.2.6');
  for (const change of [
    (v) => (v.desktop.commit = '2'.repeat(40)),
    (v) => (v.blender.repo = 'other'),
    (v) => (v.blender.manifestVersion = 2),
    (v) => (v.emulator.protocolVersion = '2.0'),
    (v) => (v.emulator.git_tag = 'v0.2.0'),
    (v) => (v.emulator.fixtures = 'bad'),
    (v) => (v.blender.artifact = 'bad'),
    ...targets.map((t) => (v) => delete v.emulator.artifacts[t]),
  ]) {
    const copy = structuredClone(lock);
    change(copy);
    assert.throws(() => validateLock(policy, copy, commit));
  }
});

test('BBK_TARGET_TRIPLE 允许交叉编译覆盖并拒绝非法目标', () => {
  const prev = process.env.BBK_TARGET_TRIPLE;
  try {
    process.env.BBK_TARGET_TRIPLE = 'x86_64-apple-darwin';
    assert.equal(detectTargetTriple(), 'x86_64-apple-darwin');
    process.env.BBK_TARGET_TRIPLE = 'invalid-triple';
    assert.throws(() => detectTargetTriple(), /Unsupported BBK_TARGET_TRIPLE/);
  } finally {
    if (prev === undefined) delete process.env.BBK_TARGET_TRIPLE;
    else process.env.BBK_TARGET_TRIPLE = prev;
  }
});
