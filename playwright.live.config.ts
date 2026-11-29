import { defineConfig, devices } from '@playwright/test';

// LIVE-mode browser tests (Phase 1B.6): the real administrator and onboarding interface against the disposable local
// Supabase stack. Started by scripts/e2e-live.cjs, which runs the portal in an isolated copy on a free port with fake
// provider credentials and a stubbed CAPTCHA widget. Never pointed at a hosted project. Demo-mode specs stay in the
// default config (playwright.config.ts), which ignores tests/live.
const portal = process.env.HMS_LIVE_PORTAL_URL;
if (!portal) throw new Error('HMS_LIVE_PORTAL_URL is required: run node scripts/e2e-live.cjs');

export default defineConfig({
  testDir: './tests/live',
  testMatch: /.*\.live\.spec\.ts/,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-live' }]],
  timeout: 300000,
  workers: 1,
  fullyParallel: false,
  use: { baseURL: portal, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  projects: [{ name: 'live-desktop' }],
});
