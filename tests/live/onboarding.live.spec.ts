// LIVE-mode browser tests of the staff onboarding interface (Phase 1B.6). Run through scripts/e2e-live.cjs only:
// real portal, real Supabase Auth/Postgres on the disposable local stack, synthetic accounts, stubbed CAPTCHA widget.
import { test, expect, type Page, type Browser } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-require-imports */
const L = require('../db/lib.cjs');
const F = require('../db/fixtures.cjs');
/* eslint-enable @typescript-eslint/no-require-imports */

type Account = { email: string; password: string; totpSecret?: string; id: string; key?: string };

const TEAM = '/admin/team-management';
let adminA: Account, adminB: Account;

/** The widget script is replaced by a stub so no request leaves the machine; it hands the form a token immediately. */
async function stubCaptcha(page: Page) {
  await page.route('https://challenges.cloudflare.com/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/javascript', body: '/* test stub */' }),
  );
  await page.addInitScript(() => {
    (window as unknown as { turnstile: unknown }).turnstile = {
      render: (_el: unknown, o: { callback: (t: string) => void }) => {
        setTimeout(() => o.callback('qa-token'), 30);
        return 'qa-widget';
      },
      remove() {},
      reset() {},
    };
  });
}
async function newPage(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await stubCaptcha(page);
  return page;
}
/** Types a TOTP, retrying the neighbouring time steps if the server clock is a step away. */
async function enterTotp(page: Page, secret: string, label: string, button: string) {
  for (const offset of [0, -1, 1]) {
    await page.getByLabel(label).fill(L.totp(secret, offset));
    await page.getByRole('button', { name: button }).click();
    const failed = await page
      .locator('.form-error')
      .first()
      .waitFor({ timeout: 2500 })
      .then(() => true)
      .catch(() => false);
    if (!failed) return;
  }
}
async function signIn(page: Page, u: Account) {
  await page.goto('/login');
  await page.getByLabel('Work email').fill(u.email);
  await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('6-digit authenticator code')).toBeVisible({ timeout: 60000 });
}
async function signInStaff(page: Page, u: Account, landing: RegExp) {
  await signIn(page, u);
  await enterTotp(page, u.totpSecret!, '6-digit authenticator code', 'Verify & sign in');
  await expect(page).toHaveURL(landing, { timeout: 60000 });
}
// onboarding rows only: the team-roles list below shows the same names with a 'Save roles' button
const row = (page: Page, name: string) =>
  page
    .locator('.ops-item', { hasText: name })
    .filter({ hasNot: page.getByRole('button', { name: 'Save roles' }) });
async function openTeam(page: Page) {
  await page.goto(TEAM);
  await expect(page.getByText('Staff onboarding and access')).toBeVisible({ timeout: 60000 });
}
/** Invitation through the real form. Returns the new Auth user with a password set by the test (no e-mail inbox involved). */
async function invite(page: Page, name: string, role = 'Billing'): Promise<Account> {
  const email = `${name.toLowerCase().replace(/\W+/g, '')}-${F.rand()}@qa.example.test`;
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Initial role').selectOption({ label: role });
  await page.getByRole('button', { name: 'Invite staff' }).click();
  await expect(page.getByText('Invitation requested.')).toBeVisible({ timeout: 60000 });
  await expect(row(page, name)).toContainText('Invited');
  const user = L.one(`select id from auth.users where email='${email}'`);
  const password = L.strongPassword();
  const r = await L.serviceClient().auth.admin.updateUserById(user.id, { password, email_confirm: true });
  if (r.error) throw new Error(r.error.message);
  return { email, password, id: user.id };
}
async function verifyIdentity(page: Page, name: string): Promise<string> {
  await page.getByLabel('Verification note (no ID numbers)').fill('checked staff ID card at reception');
  await row(page, name).getByRole('button', { name: 'Verify identity and issue code' }).click();
  const code = page.locator('code.setup-secret').first();
  await expect(code).toHaveText(/^\d{8}$/, { timeout: 60000 });
  return (await code.textContent())!;
}
/** The invitee's first sign-in: enrol the authenticator from the setup key on screen, then enter the confirmation code. */
async function inviteeEnrolAndConfirm(page: Page, u: Account, code: string) {
  await signIn(page, u);
  const secret = (await page.locator('code.setup-secret').first().textContent())!.trim();
  u.totpSecret = secret;
  await enterTotp(page, secret, '6-digit authenticator code', 'Verify & sign in');
  await expect(page.getByLabel('8-digit confirmation code')).toBeVisible({ timeout: 60000 });
  await page.getByLabel('8-digit confirmation code').fill(code);
  await page.getByRole('button', { name: 'Confirm identity' }).click();
  await expect(page.getByText('An administrator must now approve your access')).toBeVisible({
    timeout: 60000,
  });
}
function dialogs(page: Page, reasons: string[]) {
  page.on('dialog', async (d) => {
    if (d.type() === 'prompt') await d.accept(reasons.shift() ?? 'synthetic reason for the test');
    else await d.accept();
  });
}

test.beforeAll(async () => {
  const st = L.loadState();
  adminA = { ...st.users.admin1 };
  adminB = await F.attestedStaff('uiadmin', 'super_admin');
});

test('successful onboarding: invite, independent identity check, confirmation code, approval, first staff sign-in', async ({
  browser,
}) => {
  const a = await newPage(browser);
  await signInStaff(a, adminA, /\/admin/);
  await openTeam(a);
  const invitee = await invite(a, 'Success Invitee');

  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  await openTeam(b);
  const code = await verifyIdentity(b, 'Success Invitee');
  await expect(row(b, 'Success Invitee')).toContainText('Identity verified');

  const c = await newPage(browser);
  await inviteeEnrolAndConfirm(c, invitee, code);

  await b.reload();
  await expect(row(b, 'Success Invitee')).toContainText('Confirmed');
  await row(b, 'Success Invitee').getByRole('button', { name: 'Approve access' }).click();
  await expect(b.getByText('Access approved.')).toBeVisible({ timeout: 60000 });
  await expect(row(b, 'Success Invitee')).toContainText('Active');

  const d = await newPage(browser);
  await signInStaff(d, invitee, /\/staff/);
});

test('denied: the administrator who invited someone cannot approve them', async ({ browser }) => {
  const a = await newPage(browser);
  await signInStaff(a, adminA, /\/admin/);
  await openTeam(a);
  const invitee = await invite(a, 'Denied Invitee');
  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  await openTeam(b);
  const code = await verifyIdentity(b, 'Denied Invitee');
  await inviteeEnrolAndConfirm(await newPage(browser), invitee, code);

  await a.reload();
  await expect(row(a, 'Denied Invitee')).toContainText('Confirmed');
  await row(a, 'Denied Invitee').getByRole('button', { name: 'Approve access' }).click();
  await expect(a.locator('.form-error')).toContainText('Access denied');
  expect(L.scalar(`select state from hms.staff_onboarding where user_id='${invitee.id}'`)).toBe('confirmed');
});

test('a wrong confirmation code is refused and counted', async ({ browser }) => {
  const a = await newPage(browser);
  await signInStaff(a, adminA, /\/admin/);
  await openTeam(a);
  const invitee = await invite(a, 'Wrongcode Invitee');
  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  await openTeam(b);
  const code = await verifyIdentity(b, 'Wrongcode Invitee');
  const c = await newPage(browser);
  await signIn(c, invitee);
  const secret = (await c.locator('code.setup-secret').first().textContent())!.trim();
  await enterTotp(c, secret, '6-digit authenticator code', 'Verify & sign in');
  const wrong = code === '00000000' ? '11111111' : '00000000';
  await c.getByLabel('8-digit confirmation code').fill(wrong);
  await c.getByRole('button', { name: 'Confirm identity' }).click();
  await expect(c.locator('.form-error')).toContainText(/not correct|incorrect|attempt/i);
  expect(L.scalar(`select state from hms.staff_onboarding where user_id='${invitee.id}'`)).toBe(
    'identity_verified',
  );
});

test('recent-authenticator prompt: a stale check asks for a code inline and then completes the action', async ({
  browser,
}) => {
  const a = await newPage(browser);
  await signInStaff(a, adminA, /\/admin/);
  await openTeam(a);
  const invitee = await invite(a, 'Stepup Invitee');
  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  await openTeam(b);
  await expect(row(b, 'Stepup Invitee')).toBeVisible({ timeout: 60000 });
  // age the verifier's authenticator check beyond the policy window (owner-side, synthetic)
  L.sql(
    `update auth.mfa_amr_claims set updated_at=now()-interval '30 minutes' where session_id in (select id from auth.sessions where user_id='${adminB.id}')`,
  );
  await b.getByLabel('Verification note (no ID numbers)').fill('checked staff ID card at reception');
  await row(b, 'Stepup Invitee').getByRole('button', { name: 'Verify identity and issue code' }).click();
  await expect(b.getByText('Authenticator code (6 digits) to confirm it is you')).toBeVisible({
    timeout: 60000,
  });
  expect(L.scalar(`select state from hms.staff_onboarding where user_id='${invitee.id}'`)).toBe('invited');
  for (const offset of [0, -1, 1]) {
    await b
      .getByLabel('Authenticator code (6 digits) to confirm it is you')
      .fill(L.totp(adminB.totpSecret, offset));
    await b.getByRole('button', { name: 'Verify and continue' }).click();
    const done = await b
      .getByText('Verified. The action was completed.')
      .waitFor({ timeout: 4000 })
      .then(() => true)
      .catch(() => false);
    if (done) break;
  }
  await expect(b.locator('code.setup-secret').first()).toHaveText(/^\d{8}$/, { timeout: 30000 });
  expect(L.scalar(`select state from hms.staff_onboarding where user_id='${invitee.id}'`)).toBe(
    'identity_verified',
  );
});

test('expired approval: an invitation that expired before approval is refused', async ({ browser }) => {
  const a = await newPage(browser);
  await signInStaff(a, adminA, /\/admin/);
  await openTeam(a);
  const invitee = await invite(a, 'Expired Invitee');
  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  await openTeam(b);
  const code = await verifyIdentity(b, 'Expired Invitee');
  await inviteeEnrolAndConfirm(await newPage(browser), invitee, code);
  L.sql(
    `update hms.staff_onboarding set invite_expires_at=now()-interval '1 minute' where user_id='${invitee.id}'`,
  );
  await b.reload();
  await row(b, 'Expired Invitee').getByRole('button', { name: 'Approve access' }).click();
  await expect(b.locator('.form-error')).toContainText('expired');
  expect(L.scalar(`select state from hms.staff_onboarding where user_id='${invitee.id}'`)).toBe('confirmed');
});

test('administrative revocation and recovery: deactivate stops access; resetting the authenticator restarts onboarding', async ({
  browser,
}) => {
  const a = await newPage(browser);
  await signInStaff(a, adminA, /\/admin/);
  await openTeam(a);
  const invitee = await invite(a, 'Revoked Invitee');
  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  await openTeam(b);
  const code = await verifyIdentity(b, 'Revoked Invitee');
  await inviteeEnrolAndConfirm(await newPage(browser), invitee, code);
  await b.reload();
  await row(b, 'Revoked Invitee').getByRole('button', { name: 'Approve access' }).click();
  await expect(row(b, 'Revoked Invitee')).toContainText('Active', { timeout: 60000 });
  const live = await newPage(browser);
  await signInStaff(live, invitee, /\/staff/);

  // recovery: lost device -> reset authenticator -> onboarding restarts, old session gone, no staff access in between
  dialogs(a, ['lost phone, verified in person']);
  await a.reload();
  await row(a, 'Revoked Invitee').getByRole('button', { name: 'Reset authenticator' }).click();
  await expect(a.getByText('Authenticator reset. Verification must be completed again.')).toBeVisible({
    timeout: 60000,
  });
  await expect(row(a, 'Revoked Invitee')).toContainText('Invited');
  expect(L.scalar(`select count(*) from auth.mfa_factors where user_id='${invitee.id}'`)).toBe(0);
  expect(L.scalar(`select count(*) from auth.sessions where user_id='${invitee.id}'`)).toBe(0);

  // revocation of a different active person: deactivate through the UI; the database refuses them on the next call
  const target = await F.attestedStaff('uirevoke', 'billing');
  dialogs(b, ['left the hospital']);
  await b.reload();
  await expect(row(b, 'QA uirevoke')).toContainText('Active', { timeout: 60000 });
  await row(b, 'QA uirevoke').getByRole('button', { name: 'Deactivate' }).click();
  await expect(b.getByText('Deactivated. Their access stops on the next request.')).toBeVisible({
    timeout: 60000,
  });
  expect(L.scalar(`select state from hms.staff_onboarding where user_id='${target.id}'`)).toBe('suspended');
  expect(L.scalar(`select count(*) from auth.sessions where user_id='${target.id}'`)).toBe(0);
});

test('a stale authenticator check on opening the page asks for a code instead of failing', async ({
  browser,
}) => {
  const b = await newPage(browser);
  await signInStaff(b, adminB, /\/admin/);
  L.sql(
    `update auth.mfa_amr_claims set updated_at=now()-interval '30 minutes' where session_id in (select id from auth.sessions where user_id='${adminB.id}')`,
  );
  await b.goto(TEAM);
  await expect(b.getByText('Authenticator code (6 digits) to confirm it is you')).toBeVisible({
    timeout: 60000,
  });
  for (const offset of [0, -1, 1]) {
    await b
      .getByLabel('Authenticator code (6 digits) to confirm it is you')
      .fill(L.totp(adminB.totpSecret, offset));
    await b.getByRole('button', { name: 'Verify and continue' }).click();
    const done = await b
      .getByText('Verified. The action was completed.')
      .waitFor({ timeout: 4000 })
      .then(() => true)
      .catch(() => false);
    if (done) break;
  }
  await expect(b.locator('.ops-item', { hasText: 'QA uiadmin' }).first()).toBeVisible({ timeout: 60000 });
});
