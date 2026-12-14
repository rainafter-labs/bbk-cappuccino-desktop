import { readdirSync } from 'node:fs';
import { join, posix, relative as relativePath, sep } from 'node:path';
import ts from 'typescript';
import { lockName, readLocal, sha256, sourcePath, ui, validateLock } from './manifest.mjs';
import { merge } from './merge.mjs';

const lf = (text) => text.replaceAll('\r\n', '\n');

function imports(text) {
  return ts.preProcessFile(text, true, true).importedFiles.map((f) => f.fileName);
}

function relativePaths(file, specifier) {
  const path = posix.join(posix.dirname(file), specifier).replace(/\.jsx?$/, '');
  if (path.startsWith('../') || path === '..') return [];
  return [path, path + '.ts', path + '.tsx', path + '/index.ts', path + '/index.tsx'];
}

export function planChanges(root, tmp, { lock, raw }, source, add = []) {
  const next = structuredClone(lock);
  const files = [],
    blockers = [],
    dependencies = [],
    writes = [];
  const expected = new Map([[lockName, raw]]);
  const queue = new Set(Object.keys(lock.files));
  const excluded = new Set([...lock.localOnly, ...lock.exclude]);
  const dir = join(root, ui);
  const existing = new Set(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relativePath(dir, join(entry.parentPath, entry.name)).split(sep).join('/')),
  );
  const localOnly = [...existing].filter((file) => !queue.has(file)).sort();
  const localNames = new Set(localOnly.map((file) => file.toLowerCase()));
  const requiredBy = new Map();
  const packages = new Set();
  function include(file, from) {
    if (queue.has(file)) return;
    sourcePath(file);
    if (excluded.has(file) || localNames.has(file.toLowerCase()) || !source.tree.has(file)) {
      blockers.push(file + ' 无法引入（已排除、本地独有或上游缺失）');
      return;
    }
    queue.add(file);
    if (from) requiredBy.set(file, from);
  }
  for (const file of add) include(file);

  // Why: 只随已选组件引入实际引用的相对模块，不把整个上游注册表加入桌面应用。
  for (const file of queue) {
    const record = lock.files[file];
    const relative = ui + '/' + file;
    const before = readLocal(root, relative);
    expected.set(relative, before);
    const remote = source.read(file);
    const row = { path: file };
    files.push(row);
    let text;
    if (record) {
      const base = source.read(file, record.revision);
      if (base === null || sha256(base) !== record.sha256) throw new Error(file + ' 上游基线 SHA-256 校验失败');
      if (before === null || remote === null) {
        row.status = before === null ? 'missing' : 'removed';
        blockers.push(file + (before === null ? ' 本地缺失' : ' 上游已删除，保留本地文件'));
        continue;
      }
      row.localModified = sha256(lf(before)) !== record.localSha256;
      row.adapted = lf(before) !== lf(base);
      if (file === 'LICENSE' && base !== remote) blockers.push('上游许可有变化，需人工复核');
      const result = merge(tmp, lf(base), lf(before), lf(remote));
      row.status = result.status;
      if (result.conflicts) {
        row.conflicts = result.conflicts;
        blockers.push(file + ' 存在合并冲突');
        continue;
      }
      text = result.text;
    } else {
      if (before !== null) throw new Error('拒绝覆盖本地文件 ' + file);
      row.status = 'add';
      row.requiredBy = requiredBy.get(file);
      text = lf(remote);
    }
    if (file !== 'LICENSE') {
      for (const specifier of imports(text)) {
        if (specifier.startsWith('.')) {
          const candidates = relativePaths(file, specifier);
          if (candidates.some((p) => queue.has(p) || existing.has(p))) continue;
          const path = candidates.find((p) => source.tree.has(p));
          if (path) include(path, file);
          else blockers.push(file + ' 缺少相对依赖 ' + specifier);
        } else if (!specifier.startsWith('@/')) {
          packages.add(
            specifier
              .split('/')
              .slice(0, specifier.startsWith('@') ? 2 : 1)
              .join('/'),
          );
        }
      }
    }
    const changed = before === null || lf(before) !== text;
    if (changed) writes.push({ path: relative, text: before?.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text });
    next.files[file] = {
      revision: source.commit,
      sha256: sha256(remote),
      localSha256: changed || record?.sha256 !== sha256(remote) ? sha256(text) : record.localSha256,
    };
  }

  const packagePath = 'packages/ui/package.json';
  expected.set(packagePath, readLocal(root, packagePath));
  const manifest = JSON.parse(expected.get(packagePath));
  const declared = { ...manifest.peerDependencies, ...manifest.dependencies };
  for (const name of [...packages].sort()) {
    const previous = source.previous[name] ?? null;
    const current = source.current[name] ?? null;
    const local = declared[name] ?? null;
    if (!local || previous !== current) dependencies.push({ name, previous, current, local });
    if (!local) blockers.push('UI 包未声明依赖 ' + name + (current ? ' ' + current : ''));
  }
  next.revision = source.commit;
  validateLock(next);
  const available = [...source.tree.keys()]
    .filter((path) => !queue.has(path) && !excluded.has(path) && !localNames.has(path.toLowerCase()))
    .sort();
  if (JSON.stringify(lock) !== JSON.stringify(next))
    writes.push({ path: lockName, text: JSON.stringify(next, null, 2) + '\n' });
  const report = {
    base: lock.revision,
    target: source.commit,
    files,
    localOnly,
    available,
    dependencies,
    blockers,
    changes: writes.map((w) => w.path),
  };
  return { report, writes, expected };
}
