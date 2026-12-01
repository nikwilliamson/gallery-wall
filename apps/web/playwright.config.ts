import { defineConfig, devices } from '@playwright/test';

// Build and serve under a sub-path, the way GitHub Pages does, so base-path bugs show up here.
const BASE_PATH = '/salon-e2e/';
// E2E_PORT and E2E_OUT_DIR let several runs share one checkout without clobbering each other's build.
const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}${BASE_PATH}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm build && pnpm preview --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}${BASE_PATH}`,
    env: { BASE_PATH },
    reuseExistingServer: !process.env.CI,
  },
});
