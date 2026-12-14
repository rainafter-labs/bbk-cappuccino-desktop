import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

export function merge(tmp, base, local, remote) {
  if (local === remote) return { status: 'aligned', text: local };
  if (local === base) return { status: 'update', text: remote };
  if (remote === base) return { status: 'local', text: local };

  // Why: 在临时目录保留三份输入，冲突标记只读取到内存，绝不写回组件。
  for (const [name, text] of Object.entries({ base, local, remote })) writeFileSync(join(tmp, name), text);
  const result = spawnSync('git', ['merge-file', '-p', '--diff3', 'local', 'base', 'remote'], {
    cwd: tmp,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status === 0) return { status: 'merge', text: result.stdout };
  if (result.status === null || result.status > 127) throw new Error('三方合并失败 ' + result.stderr);
  const conflicts = [];
  const marker = /^<<<<<<< local\n([\s\S]*?)^\|{7} base\n[\s\S]*?^=======\n([\s\S]*?)^>>>>>>> remote$/gm;
  for (const match of result.stdout.matchAll(marker)) {
    const [, ours, theirs] = match;
    const offset = local.indexOf(ours);
    const unique = ours && offset >= 0 && offset === local.lastIndexOf(ours);
    conflicts.push({
      line: result.stdout.slice(0, match.index).split('\n').length,
      localLine: unique ? local.slice(0, offset).split('\n').length : null,
      local: ours.trimEnd().split('\n').slice(0, 3),
      remote: theirs.trimEnd().split('\n').slice(0, 3),
    });
  }
  if (!conflicts.length) throw new Error('无法定位三方合并冲突');
  return { status: 'conflict', conflicts };
}
