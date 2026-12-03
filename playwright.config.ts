import { defineConfig, devices } from '@playwright/test';
import './e2e/env';

// Runs the e2e tests against the local dev server (port 8080).
// Traces, screenshots and videos are OFF on purpose: they could capture passwords typed into forms.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Not the default test-results/: Playwright empties its output folder on every run, and test-results/design, /mobile and /lighthouse hold our screenshots.
  outputDir: './test-results/_playwright',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:8080',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  // Desktop, Pixel 7 and iPhone 13. Only Chromium is installed here, so the iPhone project is Chromium with the iPhone 13 screen, touch and user agent (not real WebKit).
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'pixel7', use: { ...devices['Pixel 7'] } },
    { name: 'iphone13', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:8080',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
