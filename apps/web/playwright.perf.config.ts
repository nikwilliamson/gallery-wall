import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Performance measurements (docs/spikes/S3-snapping.md). Not part of `pnpm e2e`: the files
 * end in `.perf.ts`, which the normal run does not pick up. Run with
 * `pnpm exec playwright test -c playwright.perf.config.ts` from apps/web.
 */
export default defineConfig({
  ...base,
  testDir: './e2e/perf',
  testMatch: /.*\.perf\.ts/,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
});
