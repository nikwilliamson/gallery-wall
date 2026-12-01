import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['packages/*', 'apps/web', 'tooling'],
    coverage: {
      provider: 'v8',
      // Coverage is only meaningful for a full run: with `--project`, these globs match nothing.
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/index.ts', '**/types.ts', '**/fixtures.ts'],
      // The headless packages hold all the real logic (docs/PLAN.md, M0.6).
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
});
