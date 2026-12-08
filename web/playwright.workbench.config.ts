import { defineConfig, devices } from '@playwright/test';

/**
 * Real-stack workbench acceptance: the dev stack inside the asbot dev
 * container serves the app (Vite 3000 proxying Core 5310, plugin runtime and
 * the scripted demo LLM), so this config only drives the browser. The admin
 * credentials come from the environment; the runner script kept outside the
 * repository exports them, so no test credential lives here.
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'workbench-real-stack.spec.ts',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  outputDir: 'test-results/workbench-real',
  use: {
    baseURL: process.env.WB_E2E_WEB_URL ?? 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
});
