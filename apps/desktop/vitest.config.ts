import { createVitestConfig } from '@bbk-cappuccino/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig(createVitestConfig(import.meta.dirname));
