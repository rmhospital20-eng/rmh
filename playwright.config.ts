import { defineConfig, devices } from '@playwright/test';

// Defaults are unchanged (website 3000, portal 3001, reuse running dev servers outside CI).
// For a clean, isolated run set HMS_E2E_ISOLATED=1 and use other ports; see scripts/e2e-isolated.cjs.
const websitePort = process.env.HMS_E2E_WEBSITE_PORT ?? '3000';
const portalPort = process.env.HMS_E2E_PORTAL_PORT ?? '3001';
const isolated = process.env.HMS_E2E_ISOLATED === '1';
const websiteUrl = `http://localhost:${websitePort}`;
const portalUrl = `http://localhost:${portalPort}`;
const reuse = !process.env.CI && !isolated;
// `next dev -p` is fixed inside the app scripts, so an isolated run starts next directly on its own port.
const dev = (app: 'website' | 'portal', port: string) =>
  isolated ? `pnpm --filter @hms/${app} exec next dev -p ${port}` : `pnpm dev:${app}`;

export default defineConfig({
  testDir: './tests',
  // Database suites (tests/db) are node:test files, not Playwright specs.
  testMatch: /.*\.spec\.ts/,
  // Live-mode specs need the local Supabase stack: they run through playwright.live.config.ts only.
  testIgnore: /tests[\\/]live[\\/]/,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 30000,
  use: { baseURL: websiteUrl, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'tablet', use: { viewport: { width: 768, height: 1024 }, isMobile: false } },
  ],
  webServer: [
    {
      command: dev('website', websitePort),
      url: websiteUrl,
      reuseExistingServer: reuse,
      timeout: 120000,
      env: { HMS_DEMO_MODE: 'true', NEXT_PUBLIC_PORTAL_URL: portalUrl },
    },
    {
      command: dev('portal', portalPort),
      url: `${portalUrl}/login`,
      reuseExistingServer: reuse,
      timeout: 120000,
      env: { HMS_DEMO_MODE: 'true', NEXT_PUBLIC_WEBSITE_URL: websiteUrl },
    },
  ],
});
