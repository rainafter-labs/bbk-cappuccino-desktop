import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const ASSETS_I518_DIST = path.resolve(import.meta.dirname, '../../packages/assets-i518/dist');
const ASSETS_SCENE_DIST = path.resolve(import.meta.dirname, '../../packages/assets-scene/dist');

interface AssetRouteEntry {
  route: string;
  filePath: string;
  mime: string;
  required: boolean;
  hint: string;
}

// 开发期通过中间件直接挂载、构建期将优化后手机与书桌场景资产打入 dist/assets/*，避免冗余副本。
function serveAndBundleBbkAssets(): Plugin {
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
      route: '/assets/scene/desk-2009.optimized.glb',
      filePath: path.join(ASSETS_SCENE_DIST, 'desk-2009.optimized.glb'),
      mime: 'model/gltf-binary',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-scene run build',
    },
    {
      route: '/assets/scene/desk-manifest.json',
      filePath: path.join(ASSETS_SCENE_DIST, 'desk-manifest.json'),
      mime: 'application/json; charset=utf-8',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-scene run build',
    },
    {
      route: '/assets/scene/lightmap-day.png',
      filePath: path.join(ASSETS_SCENE_DIST, 'lightmap-day.png'),
      mime: 'image/png',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-scene run build',
    },
    {
      route: '/assets/scene/lightmap-dusk.png',
      filePath: path.join(ASSETS_SCENE_DIST, 'lightmap-dusk.png'),
      mime: 'image/png',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-scene run build',
    },
    {
      route: '/assets/scene/lightmap-night.png',
      filePath: path.join(ASSETS_SCENE_DIST, 'lightmap-night.png'),
      mime: 'image/png',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-scene run build',
    },
    {
      route: '/assets/scene/exterior-night.png',
      filePath: path.join(ASSETS_SCENE_DIST, 'exterior-night.png'),
      mime: 'image/png',
      required: true,
      hint: 'pnpm --filter @bbk-cappuccino/assets-scene run build',
    },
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
  plugins: [react(), serveAndBundleBbkAssets()],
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
  },
});
