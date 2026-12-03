import { defineConfig, devices } from '@playwright/test';
import './e2e/env';

// The PWA checks need the PRODUCTION build (the service worker is switched off in dev).
// Build first: NITRO_PRESET=node-server npx vite build   then:   npx playwright test -c playwright.pwa.config.ts
// The server is started on port 4173 with the private settings from .env.local (nothing is printed).
export default defineConfig({
  testDir: './e2e-pwa',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Not the default test-results/: Playwright empties its output folder on every run, and test-results/design, /mobile and /lighthouse hold our screenshots.
  outputDir: './test-results/_playwright',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'off', screenshot: 'off', video: 'off', serviceWorkers: 'allow' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node --env-file=.env.local .output/server/index.mjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 60_000,
    env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '4173' },
  },
});
