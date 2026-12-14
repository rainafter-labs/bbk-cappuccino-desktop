import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadLock } from './manifest.mjs';
import { fetchUpstream } from './upstream.mjs';
import { planChanges } from './diff.mjs';
import { applyChanges } from './update.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const [command, ...args] = process.argv.slice(2);
const labels = {
  aligned: '一致',
  local: '保留本地适配',
  update: '上游更新',
  merge: '三方合并',
  add: '新增',
  conflict: '冲突',
  missing: '本地缺失',
  removed: '上游删除',
};

function display(result) {
  const { base, target, files, localOnly, available, dependencies, blockers, changes, applied } = result;
  console.log('Liquid Glass  ' + base + ' → ' + target);
  console.log(
    Object.entries(labels)
      .map(([status, label]) => label + ' ' + files.filter((f) => f.status === status).length)
      .join('  '),
  );
  for (const item of files) {
    if (item.status === 'aligned' && !item.localModified) continue;
    console.log(
      '  ' +
        labels[item.status] +
        '  ' +
        item.path +
        (item.localModified ? '  [同步后修改]' : '') +
        (item.requiredBy ? '  ← ' + item.requiredBy : ''),
    );
    for (const c of item.conflicts ?? []) {
      console.log(c.localLine ? '    本地第 ' + c.localLine + ' 行' : '    合并结果第 ' + c.line + ' 行');
      for (const line of c.local) console.log('    本地 ' + line);
      for (const line of c.remote) console.log('    上游 ' + line);
    }
  }
  if (localOnly.length) console.log('本地独有  ' + localOnly.join('、'));
  if (available.length) console.log('可选组件和模块  ' + available.join('、'));
  for (const dep of dependencies)
    console.log('依赖变化  ' + dep.name + '  ' + dep.previous + ' → ' + dep.current + '  本地 ' + dep.local);
  if (blockers.length) console.log('未写入  ' + blockers.join('；'));
  else if (changes.length) console.log((applied ? '已更新' : '计划更新') + '（含锁文件）  ' + changes.join('、'));
  else console.log('无需更新');
}

function run() {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: 'boolean' },
      ref: { type: 'string' },
      add: { type: 'string', multiple: true },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (!['check', 'update'].includes(command)) throw new Error('请选择 check 或 update');
  if (values.help) {
    console.log('pnpm glass:check | pnpm glass:update [--dry-run] [--ref <完整 SHA>] [--add <相对路径>] [--json]');
    return;
  }
  const snapshot = loadLock(root);
  const tmp = mkdtempSync(join(tmpdir(), 'bbk-glass-'));
  try {
    const source = fetchUpstream(tmp, snapshot.lock, values.ref);
    const plan = planChanges(root, tmp, snapshot, source, values.add);
    const { report } = plan;
    report.applied = false;
    if (command === 'update' && !values['dry-run']) {
      if (report.blockers.length) process.exitCode = 2;
      else if (plan.writes.length) {
        applyChanges(root, plan);
        report.applied = true;
      }
    }
    if (values.json) console.log(JSON.stringify(report));
    else display(report);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  run();
} catch (error) {
  process.exitCode = 1;
  if (args.includes('--json')) console.log(JSON.stringify({ error: error.message, applied: false }));
  else console.error(error.message);
}
