#!/usr/bin/env node
/**
 * 汇总各子包 Vitest JSON 报告并输出结构化 Markdown 测试摘要到 `$GITHUB_STEP_SUMMARY`（或标准输出）。
 */

import fs from 'node:fs';
import path from 'node:path';

function decodePackageName(filename) {
  const stem = filename.replace(/\.json$/i, '');
  if (stem.includes('__')) {
    const [scope, ...rest] = stem.split('__');
    return `@${scope}/${rest.join('/')}`;
  }
  return stem;
}

function formatDurationMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '<0.01s';
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`;
}

function relativeTestPath(filePath, rootDir) {
  const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
  return rel.startsWith('..') ? path.basename(filePath) : rel;
}

export function renderVitestSummary(reportDir, rootDir = process.cwd(), title = 'Frontend Test Report (Vitest)') {
  const files = fs.existsSync(reportDir)
    ? fs
        .readdirSync(reportDir)
        .filter((name) => name.endsWith('.json'))
        .sort()
    : [];

  const lines = [`## ${title}`, ''];
  if (files.length === 0) {
    lines.push('_未找到 Vitest JSON 测试报告。_', '');
    return lines.join('\n');
  }

  let totalFiles = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalMs = 0;

  lines.push('| Package | Files | Passed | Failed | Skipped | Duration | Status |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | :---: |');

  const details = [];
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(path.join(reportDir, file), 'utf8'));
    const pkg = decodePackageName(file);
    const results = Array.isArray(data.testResults) ? data.testResults : [];
    const fileCount = results.length;
    const passed = Number(data.numPassedTests ?? 0);
    const failed = Number(data.numFailedTests ?? 0);
    const skipped = Number(data.numPendingTests ?? 0) + Number(data.numTodoTests ?? 0);
    const durationMs = results.reduce(
      (acc, item) => acc + Math.max(0, Number(item.endTime ?? 0) - Number(item.startTime ?? 0)),
      0,
    );
    const ok = Boolean(data.success) && failed === 0;

    totalFiles += fileCount;
    totalPassed += passed;
    totalFailed += failed;
    totalSkipped += skipped;
    totalMs += durationMs;

    lines.push(
      `| \`${pkg}\` | ${fileCount} | ${passed} | ${failed} | ${skipped} | ${formatDurationMs(durationMs)} | ${ok ? '✅' : '❌'} |`,
    );

    details.push(
      `- **\`${pkg}\`** (${passed} passed${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''})`,
    );
    for (const suite of results) {
      const icon = suite.status === 'passed' ? '✅' : '❌';
      const count = Array.isArray(suite.assertionResults) ? suite.assertionResults.length : 0;
      const suiteMs = Math.max(0, Number(suite.endTime ?? 0) - Number(suite.startTime ?? 0));
      details.push(
        `  - ${icon} \`${relativeTestPath(suite.name, rootDir)}\` (${count} tests · ${formatDurationMs(suiteMs)})`,
      );
    }
  }

  const allOk = totalFailed === 0;
  lines.push(
    `| **Total (${files.length} packages)** | **${totalFiles}** | **${totalPassed}** | **${totalFailed}** | **${totalSkipped}** | **${formatDurationMs(totalMs)}** | **${allOk ? '✅' : '❌'}** |`,
  );
  lines.push('', '<details>', '<summary>Test Files Breakdown</summary>', '', ...details, '', '</details>', '');
  return lines.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const reportDir = process.argv[2] || process.env.BBK_VITEST_REPORT_DIR;
  if (!reportDir) {
    console.error('Usage: node tools/ci/vitest-summary.mjs <report-dir> [title]');
    process.exit(2);
  }
  const title = process.argv[3] || 'Frontend Test Report (Vitest)';
  const markdown = renderVitestSummary(reportDir, process.cwd(), title);
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  } else {
    process.stdout.write(markdown);
  }
}
