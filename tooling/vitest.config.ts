import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { name: 'tooling', testTimeout: 30_000, include: ['*.test.ts'] } });
