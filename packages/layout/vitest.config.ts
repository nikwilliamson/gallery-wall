import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { name: 'layout', testTimeout: 30_000, include: ['test/**/*.test.ts'] } });
