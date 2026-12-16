import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const ASSETS_I518_DIST = path.resolve(import.meta.dirname, '../../packages/assets-i518/dist');
const DESKTOP_PACKAGE_JSON = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version?: string;
};
const DESKTOP_APP_VERSION = DESKTOP_PACKAGE_JSON.version ?? '0.0.0';

const SETTINGS_ONLY_ICONS: Record<string, true> = {
  'battery-charging': true,
  check: true,
  'chevron-left': true,
  'chevron-right': true,
  cpu: true,
  gauge: true,
  keyboard: true,
  search: true,
  settings: true,
  sun: true,
  zap: true,
};

interface AssetRouteEntry {
  route: string;
  filePath: string;
  mime: string;
  required: boolean;
  hint: string;
}

// 开发期挂载手机资产和第三方许可证，构建期将同一组文件打入 dist/assets。
function serveAndBundleDesktopAssets(): Plugin {
  const uiDir = path.resolve(import.meta.dirname, '../../packages/ui');
  const files: AssetRouteEntry[] = [
    {
      route: '/assets/i518/i518.optimized.glb',
      filePath: path.join(ASSETS_I518_DIST, 'i518.optimized.glb'),
      mime: 'model/gltf-binary',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-i518 run optimize',
    },
    {
      route: '/assets/i518/manifest.json',
      filePath: path.join(ASSETS_I518_DIST, 'manifest.json'),
      mime: 'application/json; charset=utf-8',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-i518 run optimize',
    },
    {
      route: '/assets/licenses/liquid-glass.txt',
      filePath: path.join(uiDir, 'src/components/liquid-glass/LICENSE'),
      mime: 'text/plain; charset=utf-8',
      required: true,
      hint: '检查 Liquid Glass UI 的上游许可文件',
    },
    ...['core', 'react'].map((name) => ({
      route: `/assets/licenses/ui-sdk-${name}.txt`,
      filePath: path.join(uiDir, 'node_modules/@ui-sdk', name, 'LICENSE'),
      mime: 'text/plain; charset=utf-8',
      required: true,
      hint: 'pnpm install --frozen-lockfile',
    })),
  ];

  return {
    name: 'bbk-cappuccino-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url ?? '').split('?')[0];
        const hit = files.find((f) => f.route === cleanUrl);
        if (!hit) return next();
        if (!fs.existsSync(hit.filePath)) {
          res.statusCode = 404;
          res.end(`Missing ${path.basename(hit.filePath)}. Run: ${hit.hint}`);
          return;
        }
        res.setHeader('Content-Type', hit.mime);
        fs.createReadStream(hit.filePath).pipe(res);
      });
    },
    generateBundle() {
      for (const f of files) {
        if (!fs.existsSync(f.filePath)) {
          if (f.required) {
            throw new Error(`Missing ${f.filePath}. Run '${f.hint}' before building.`);
          }
          continue;
        }
        this.emitFile({
          type: 'asset',
          fileName: f.route.slice(1),
          source: fs.readFileSync(f.filePath),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveAndBundleDesktopAssets()],
  define: {
    // Why: 将 package.json 版本号在构建期注入前端作为同步初始值与浏览器预览模式兜底，避免硬编码版本号导致发版脱节。
    APP_BUILD_VERSION: JSON.stringify(DESKTOP_APP_VERSION),
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Why: 将 lucide-react 按首屏工具栏与按需设置页拆分为独立图标 chunk，避免图标与业务主包耦合，并保证设置页专属图标随 SettingsModal 懒加载。
        codeSplitting: {
          groups: [
            {
              debugName: 'lucide-icons',
              name(moduleId) {
                const normalized = moduleId.replace(/\\/g, '/');
                if (!normalized.includes('/node_modules/lucide-react/')) {
                  return null;
                }
                const iconMatch = normalized.match(/\/icons\/([^/.]+)\./);
                if (!iconMatch) {
                  return 'icons-core';
                }
                return SETTINGS_ONLY_ICONS[iconMatch[1]] ? 'icons-settings' : 'icons-toolbar';
              },
            },
          ],
        },
      },
    },
  },
});
