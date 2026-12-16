import fs from 'node:fs';
import path from 'node:path';
import { createVitestConfig } from '@bbk-cappuccino/config/vitest';
import { defineConfig } from 'vitest/config';

const desktopPackageJson = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version?: string;
};

export default defineConfig({
  ...createVitestConfig(import.meta.dirname),
  define: {
    APP_BUILD_VERSION: JSON.stringify(desktopPackageJson.version ?? '0.0.0'),
  },
});
