import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { directory, loadLock, lockName, repository, sha256, ui, validateLock } from './manifest.mjs';
import { planChanges } from './diff.mjs';
import { git } from './upstream.mjs';
import { applyChanges } from './update.mjs';

const base = 'export const top=1;\n\n// 中间保持不变\n\nexport const bottom=1;\n';
const local = base.replace('top=1', 'top=2');
const remote = base.replace('bottom=1', 'bottom=2');
const old = 'a'.repeat(40),
  next = 'b'.repeat(40);

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'glass-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(file, text) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  const get = (file) => readFileSync(join(root, file), 'utf8');
  const original = new Map([
    ['LICENSE', 'MIT\n'],
    ['engine.ts', base],
  ]);
  const tree = new Map(original);
  const lock = {
    version: 1,
    repository,
    directory,
    revision: old,
    localOnly: ['README.md'],
    exclude: ['index.ts'],
    files: {},
  };
  for (const [file, text] of original) {
    lock.files[file] = { revision: old, sha256: sha256(text), localSha256: sha256(text) };
    put(ui + '/' + file, text);
  }
  put(lockName, JSON.stringify(lock));
  put('packages/ui/package.json', JSON.stringify({ peerDependencies: { react: '^19' } }));
  put(ui + '/README.md', '本地说明');
  const source = {
    commit: next,
    tree,
    previous: {},
    current: {},
    read: (file, sha) => (sha === old ? original : tree).get(file) ?? null,
  };
  const plan = (add = []) => planChanges(root, root, loadLock(root), source, add);
  return { root, lock, tree, source, plan, put, get };
}

test('仅上游修改时更新，保留本地独有文件与可选项，重复执行不写入', (t) => {
  const { root, tree, plan, get, put } = fixture(t);
  tree.set('engine.ts', remote);
  tree.set('optional.ts', base);
  tree.set('index.ts', base);
  put(ui + '/custom.ts', local);
  const first = plan();
  assert.deepEqual(first.report.available, ['optional.ts']);
  assert.deepEqual(first.report.localOnly, ['README.md', 'custom.ts']);
  assert.equal(get(ui + '/engine.ts'), base);
  applyChanges(root, first);
  assert.equal(get(ui + '/engine.ts'), remote);
  assert.equal(get(ui + '/custom.ts'), local);
  assert.equal(get(ui + '/README.md'), '本地说明');
  assert.equal(loadLock(root).lock.files['engine.ts'].sha256, sha256(remote));
  assert.deepEqual(plan().writes, []);
});

test('仅本地修改时保留，独立修改执行三方合并并保留 CRLF', (t) => {
  const { root, put, tree, plan, get } = fixture(t);
  put(ui + '/engine.ts', local.replaceAll('\n', '\r\n'));
  assert.equal(plan().report.files[1].status, 'local');
  tree.set('engine.ts', remote);
  const merged = plan();
  assert.equal(merged.report.files[1].status, 'merge');
  assert.equal(merged.report.files[1].localModified, true);
  applyChanges(root, merged);
  assert.equal(get(ui + '/engine.ts'), remote.replace('top=1', 'top=2').replaceAll('\n', '\r\n'));
  assert.equal(plan().report.files[1].localModified, false);
  assert.deepEqual(plan().writes, []);
});

test('同一行冲突时连同其他更新一起停止，报告冲突位置', (t) => {
  const { root, put, get, tree, plan } = fixture(t);
  put(ui + '/engine.ts', local);
  tree.set('engine.ts', base.replace('top=1', 'top=3'));
  tree.set('new.ts', remote);
  const p = plan(['new.ts']);
  assert.equal(p.report.files[1].conflicts[0].line, 1);
  assert.equal(p.report.files[1].conflicts[0].localLine, 1);
  assert.deepEqual(p.report.files[1].conflicts[0].remote, ['export const top=3;']);
  assert.throws(() => applyChanges(root, p), /阻塞/);
  assert.equal(get(ui + '/engine.ts'), local);
  assert.equal(existsSync(join(root, ui, 'new.ts')), false);
  assert.equal(loadLock(root).lock.revision, old);
});

test('上游删除、本地删除和许可变化均要求人工处理', (t) => {
  const { root, tree, plan, get } = fixture(t);
  tree.delete('engine.ts');
  tree.set('LICENSE', '其他许可');
  assert.equal(plan().report.blockers.length, 2);
  assert.equal(get(ui + '/engine.ts'), base);
  rmSync(join(root, ui, 'engine.ts'));
  assert.equal(plan().report.files[1].status, 'missing');
});

test('递归补齐动态导入、相对依赖和循环引用，提示版本变化，阻止未声明依赖', (t) => {
  const { tree, plan, source } = fixture(t);
  tree.set('engine.ts', "export {a} from './controls/a';");
  tree.set('controls/a.ts', "export const a=import('../b');");
  tree.set('b.tsx', "import './engine'; import 'react/jsx-runtime'; import '@other/ui/button';");
  source.previous.react = '18';
  source.current.react = '19';
  source.current['@other/ui'] = '1';
  const { report } = plan();
  assert.deepEqual(
    report.files.slice(-2).map((f) => f.requiredBy),
    ['engine.ts', 'controls/a.ts'],
  );
  assert.equal(report.dependencies.length, 2);
  assert.match(report.blockers[0], /@other\/ui/);
  tree.delete('b.tsx');
  assert.match(plan().report.blockers[0], /缺少相对依赖/);
});

test('阻止越界路径、大小写碰撞、本地独有文件覆盖和错误基线', (t) => {
  const { lock, put, plan, tree } = fixture(t);
  for (const path of ['../outside.ts', 'a\\b.ts', '/x.ts', 'CON.ts', 'c:/a.ts'])
    assert.throws(() => plan([path]), /路径/);
  tree.set('custom.ts', base);
  put(ui + '/custom.ts', local);
  assert.match(plan(['custom.ts']).report.blockers[0], /本地独有/);
  assert.throws(() => validateLock({ ...lock, exclude: ['Engine.ts'] }), /重复/);
  lock.files['engine.ts'].sha256 = 'c'.repeat(64);
  put(lockName, JSON.stringify(lock));
  assert.throws(() => plan(), /校验失败/);
});

test('拒绝通过符号链接写入组件目录之外', { skip: process.platform === 'win32' }, (t) => {
  const { root, plan, tree } = fixture(t);
  const other = join(root, 'other');
  mkdirSync(other);
  symlinkSync(other, join(root, ui, 'linked'));
  tree.set('linked/new.ts', remote);
  assert.throws(() => plan(['linked/new.ts']), /符号链接/);
});

test('检查后发生编辑时停止，写入中途失败则恢复旧文件及新建目录', (t) => {
  const { root, put, get, tree, plan } = fixture(t);
  tree.set('engine.ts', remote);
  tree.set('dir/new.ts', base);
  const p = plan(['dir/new.ts']);
  put(ui + '/engine.ts', local);
  assert.throws(() => applyChanges(root, p), /发生变化/);
  assert.equal(get(ui + '/engine.ts'), local);
  put(ui + '/engine.ts', base);
  assert.throws(
    () =>
      applyChanges(root, p, (path, text) => {
        if (path.endsWith(lockName)) throw new Error('模拟锁文件写入失败');
        writeFileSync(path, text);
      }),
    /模拟/,
  );
  assert.equal(get(ui + '/engine.ts'), base);
  assert.equal(existsSync(join(root, ui, 'dir')), false);
  assert.equal(loadLock(root).lock.revision, old);
});

test('使用本地 Git 仓库验证 CLI 预览、指定版本、幂等、拒绝降级和网络失败', (t) => {
  const { root, put, get, lock } = fixture(t);
  const origin = join(root, 'origin');
  cpSync(import.meta.dirname, join(root, 'tools/glass/src'), { recursive: true });
  symlinkSync(join(import.meta.dirname, '..', 'node_modules'), join(root, 'node_modules'), 'junction');
  git(root, ['init', '--quiet', origin]);
  git(origin, ['config', 'core.autocrlf', 'false']);
  function commit(text) {
    put('origin/' + directory + '/engine.ts', text);
    git(origin, ['add', '.']);
    git(origin, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--no-gpg-sign',
      '-qm',
      '同步测试',
    ]);
    return git(origin, ['rev-parse', 'HEAD']).trim();
  }
  put('origin/LICENSE', 'MIT\n');
  put('origin/package.json', '{}');
  const first = commit(base);
  lock.revision = first;
  for (const f of Object.values(lock.files)) f.revision = first;
  put(lockName, JSON.stringify(lock));
  const second = commit(remote);
  commit(remote.replace('bottom=2', 'bottom=3'));
  const url = pathToFileURL(origin).href;
  function cli(code, ...args) {
    const res = spawnSync(process.execPath, [join(root, 'tools/glass/src/cli.mjs'), ...args, '--json'], {
      encoding: 'utf8',
      cwd: root,
      env: {
        ...process.env,
        GIT_DIR: join(root, 'unused.git'),
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'url.' + url + '.insteadOf',
        GIT_CONFIG_VALUE_0: repository,
      },
    });
    assert.equal(res.status, code, res.stderr + res.stdout);
    return JSON.parse(res.stdout);
  }
  const result = cli(0, 'update', '--dry-run', '--ref', second);
  assert.equal(result.target, second);
  assert.equal(existsSync(join(root, 'unused.git')), false);
  assert.equal(result.applied, false);
  assert.equal(get(ui + '/engine.ts'), base);
  assert.equal(cli(0, 'update', '--ref', second).applied, true);
  assert.equal(get(ui + '/engine.ts'), remote);
  assert.deepEqual(cli(0, 'check', '--ref', second).changes, []);
  put(ui + '/engine.ts', remote.replace('bottom=2', 'bottom=4'));
  const conflict = cli(2, 'update');
  assert.equal(conflict.applied, false);
  assert.equal(conflict.blockers.length, 1);
  assert.equal(get(ui + '/engine.ts'), remote.replace('bottom=2', 'bottom=4'));
  put(ui + '/engine.ts', remote);
  assert.match(cli(1, 'update', '--ref', first).error, /拒绝回退/);
  rmSync(origin, { recursive: true });
  assert.match(cli(1, 'update').error, /fetch/);
  assert.equal(get(ui + '/engine.ts'), remote);
  assert.equal(loadLock(root).lock.revision, second);
});
