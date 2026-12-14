import fs from 'node:fs';
import path from 'node:path';

/**
 * 构建工作区统一的 Vitest 配置：
 * - 当包目录含 `src/` 时统一映射 `@` 别名；
 * - 在 GitHub Actions 下关闭默认重复写入 `$GITHUB_STEP_SUMMARY` 的单包摘要，保留行级失败注解；
 * - 设置 `BBK_VITEST_REPORT_DIR` 时为每个子包写出结构化 JSON 报告，供 CI 聚合脚本生成统一表格。
 */
export function createVitestConfig(packageDir, extra = {}) {
  const pkgJsonPath = path.join(packageDir, 'package.json');
  const pkgName = fs.existsSync(pkgJsonPath)
    ? JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')).name
    : path.basename(packageDir);
  const safeName = pkgName.replace(/^@/, '').replace(/[\\/]+/g, '__');

  const reporters = ['default'];
  if (process.env.GITHUB_ACTIONS === 'true') {
    // Why: Turbo 并行触发 7 个子包各自运行 Vitest，内置 github-actions reporter 默认会追加 7 份无包名的重复报告。
    reporters.push(['github-actions', { jobSummary: { enabled: false } }]);
  }

  const reportDir = process.env.BBK_VITEST_REPORT_DIR?.trim();
  if (reportDir) {
    fs.mkdirSync(reportDir, { recursive: true });
    reporters.push(['json', { outputFile: path.join(reportDir, `${safeName}.json`) }]);
  }

  const srcDir = path.join(packageDir, 'src');
  const resolveAlias = fs.existsSync(srcDir) ? { '@': srcDir } : {};

  return {
    ...extra,
    resolve: {
      ...extra.resolve,
      alias: {
        ...resolveAlias,
        ...extra.resolve?.alias,
      },
    },
    test: {
      reporters,
      ...extra.test,
    },
  };
}
