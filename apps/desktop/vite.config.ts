import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const ASSETS_I518_DIST = path.resolve(import.meta.dirname, '../../packages/assets-i518/dist');

// 开发期通过中间件直接挂载、构建期将优化后 GLB 与 manifest 原样打入 dist/assets/i518，避免复制到 public/ 产生冗余副本。
function serveAndBundleI518Assets(): Plugin {
  const files: Array<{ route: string; filename: string; mime: string }> = [
    {
      route: '/assets/i518/i518.optimized.glb',
      filename: 'i518.optimized.glb',
      mime: 'model/gltf-binary',
    },
    {
      route: '/assets/i518/manifest.json',
      filename: 'manifest.json',
      mime: 'application/json; charset=utf-8',
    },
  ];

  return {
    name: 'bbk-i518-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url ?? '').split('?')[0];
        const hit = files.find((f) => f.route === cleanUrl);
        if (!hit) return next();
        const filePath = path.join(ASSETS_I518_DIST, hit.filename);
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.end(`Missing ${hit.filename}. Run pnpm --filter @bbk-cappuccino/assets-i518 run optimize.`);
          return;
        }
        res.setHeader('Content-Type', hit.mime);
        fs.createReadStream(filePath).pipe(res);
      });
    },
    generateBundle() {
      for (const f of files) {
        const filePath = path.join(ASSETS_I518_DIST, f.filename);
        if (!fs.existsSync(filePath)) {
          throw new Error(
            `Missing ${filePath}. Run 'pnpm --filter @bbk-cappuccino/assets-i518 run optimize' before building.`,
          );
        }
        this.emitFile({
          type: 'asset',
          fileName: f.route.slice(1),
          source: fs.readFileSync(filePath),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), serveAndBundleI518Assets()],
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
