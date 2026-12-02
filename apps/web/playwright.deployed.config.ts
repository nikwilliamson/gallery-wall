import { defineConfig, devices } from '@playwright/test';

/**
 * The v1 gate against the DEPLOYED site (docs/gate-v1.md): no build and no local server,
 * just the journey and the smoke test pointed at the live URL. Run it after a deploy:
 *
 *   pnpm --filter @salon/web e2e:deployed
 *   SALON_URL=https://example.org/salon/ pnpm --filter @salon/web e2e:deployed
 *
 * It is not part of CI: the deploy happens after CI, so CI would test the previous build.
 */
const raw = process.env.SALON_URL ?? 'https://nikwilliamson.github.io/gallery-wall/';
// The specs go to './' and './#/debug', which only resolve under the site's path if the base ends in a slash.
const baseURL = raw.endsWith('/') ? raw : `${raw}/`;

export default defineConfig({
  testDir: './e2e',
  testMatch: ['gate.v1.spec.ts', 'smoke.spec.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  // A real network sits between the test and the site.
  timeout: 180_000,
  expect: { timeout: 15_000 },
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
