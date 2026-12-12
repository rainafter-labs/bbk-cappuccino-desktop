// SPDX-License-Identifier: GPL-3.0-or-later
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Why: 仅放行已审核的完整表达式，避免将包含 MIT 的任意 AND/OR 组合误判为兼容。
const allowed = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0 OR MIT',
  'MIT OR Apache-2.0',
]);

export function checkLicenses(report) {
  let count = 0;
  for (const [license, packages] of Object.entries(report)) {
    if (!Array.isArray(packages) || !packages.length) throw new Error('无效的 pnpm 许可分组');
    for (const item of packages) {
      if (
        !allowed.has(license) ||
        item.license !== license ||
        !item.name ||
        !Array.isArray(item.versions) ||
        !item.versions.length ||
        !item.versions.every((v) => typeof v === 'string' && v.trim())
      ) {
        throw new Error(`未通过许可检查 ${item.name} @ ${item.versions} (${license} / ${item.license})`);
      }
      count += item.versions.length;
    }
  }
  if (!count) throw new Error('缺少 pnpm 生产依赖清单');
  return count;
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  // Why: 复用当前 pnpm 入口，Windows 下无需启动命令解释器。
  const data = execFileSync(process.execPath, [process.env.npm_execpath, 'licenses', 'list', '--prod', '--json'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const count = checkLicenses(JSON.parse(data));
  console.log(`已检查 ${count} 个 Node 生产依赖版本`);
}
