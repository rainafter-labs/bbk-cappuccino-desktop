import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readLocal } from './manifest.mjs';

// Why: 临时文件放在目标旁，避免跨文件系统重命名失败。锁文件最后替换。
function replace(path, text) {
  if (text === null) {
    rmSync(path);
    return;
  }
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, text, { flag: 'wx' });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function applyChanges(root, { report, writes, expected }, write = replace) {
  if (report.blockers.length) throw new Error('存在阻塞项，未写入');
  const check = (path) => {
    if (readLocal(root, path) !== expected.get(path)) throw new Error('检查后文件发生变化 ' + path);
  };
  for (const path of expected.keys()) check(path);
  const done = [],
    created = [];
  try {
    for (const { path, text } of writes) {
      check(path);
      const dest = join(root, path);
      const first = mkdirSync(dirname(dest), { recursive: true });
      if (first) created.push({ first, last: dirname(dest) });
      write(dest, text);
      done.push(path);
    }
  } catch (error) {
    const failures = [];
    for (const path of done.reverse()) {
      try {
        replace(join(root, path), expected.get(path));
      } catch (e) {
        failures.push(e.message);
      }
    }
    for (const { first, last } of created.reverse()) {
      for (let dir = last; ; dir = dirname(dir)) {
        try {
          rmdirSync(dir);
        } catch {
          break;
        }
        if (dir === first) break;
      }
    }
    if (failures.length) throw new Error(error.message + '，回滚异常 ' + failures.join('、'), { cause: error });
    throw error;
  }
}
