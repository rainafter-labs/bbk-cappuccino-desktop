import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const repository = 'https://github.com/bilalgursen/liquid-glass.git';
export const directory = 'src/components/liquid-glass';
export const ui = 'packages/ui/' + directory;
export const lockName = 'glass.lock.json';
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export function revision(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{40}$/.test(value)) throw new Error('需要完整的 40 位小写 Git 提交 SHA');
  return value;
}

// Why: 上游路径也会成为本地写入目标，三个平台使用同一套路径规则。
export function sourcePath(file) {
  if (
    typeof file !== 'string' ||
    !/^(?:[\w-]+\/)*[\w-]+\.tsx?$/.test(file) ||
    file.split('/').some((part) => /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))
  ) {
    throw new Error('不安全或不支持的组件路径 ' + file);
  }
  return file;
}

export function validateLock(lock) {
  if (
    lock.version !== 1 ||
    lock.repository !== repository ||
    lock.directory !== directory ||
    !Array.isArray(lock.localOnly) ||
    !Array.isArray(lock.exclude) ||
    !lock.files ||
    Array.isArray(lock.files) ||
    !Object.hasOwn(lock.files, 'LICENSE')
  ) {
    throw new Error('glass.lock.json 格式或上游来源无效');
  }
  revision(lock.revision);
  const names = new Set();
  for (const file of [...lock.exclude, ...lock.localOnly, ...Object.keys(lock.files)]) {
    if (file !== 'LICENSE' && file !== 'README.md') sourcePath(file);
    if (names.has(file.toLowerCase())) throw new Error('重复或冲突的路径 ' + file);
    names.add(file.toLowerCase());
  }
  for (const [file, record] of Object.entries(lock.files)) {
    if (file !== 'LICENSE') sourcePath(file);
    revision(record.revision);
    for (const key of ['sha256', 'localSha256']) {
      if (typeof record[key] !== 'string' || !/^[0-9a-f]{64}$/.test(record[key]))
        throw new Error(file + ' 的 ' + key + ' 无效');
    }
  }
  return lock;
}

export function readLocal(root, relative) {
  let path = root;
  for (const part of relative.split('/')) {
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink()) throw new Error('拒绝读写符号链接 ' + relative);
  }
  // Why: 无损读取是回滚的前提。拒绝把无效字节替换成 U+FFFD 后再写回。
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

export function loadLock(root) {
  const raw = readLocal(root, lockName);
  if (!raw) throw new Error('缺少 ' + lockName);
  return { raw, lock: validateLock(JSON.parse(raw)) };
}
