# Phase 1B / Deliverable 11: Live-mode browser test results

Specification: `tests/live/onboarding.live.spec.ts`, config `playwright.live.config.ts`, runner `scripts/e2e-live.cjs`. Log: `evidence/live-playwright-onboarding.log`. Demo-mode tests are **not** evidence for these workflows and are not counted here.

## How it runs

The runner (1) applies the same guard as the database tests and refuses anything but the identified disposable stack; (2) seeds synthetic fixtures; (3) copies the working tree **without any `.env` file** next to the repository and installs from the lockfile; (4) starts the portal there in live mode on a free port with the local stack's own keys, fake provider credentials and no scanner; (5) runs Playwright against it with one worker. The CAPTCHA widget script is replaced by a stub in each browser context, so no request leaves the machine. Existing dev servers on 3000 and 3001 and unrelated containers are never touched. Accounts are synthetic (`@qa.example.test`); the invitee's password is set by the test through the local Auth admin API (no e-mail inbox involved).

## Results: 7 of 7 pass (2.8 minutes)

| # | Scenario (through the real interface) | Result |
|---|---|---|
| 1 | **Successful onboarding:** administrator A invites through the form; administrator B records how identity was verified and receives the 8-digit code; the invitee enrols their authenticator from the on-screen key and enters the code; B approves; the invitee signs in to the staff workspace | pass |
| 2 | **Denied:** the administrator who invited someone cannot approve them ("Access denied"); the record stays `confirmed` | pass |
| 3 | **Wrong code:** refused with a message; the record stays `identity_verified` | pass |
| 4 | **Recent-authenticator prompt on an action:** with a stale check, "Verify identity and issue code" shows the inline prompt; a fresh code completes the same action without leaving the page | pass |
| 5 | **Expired approval:** an invitation that expired before approval is refused ("expired") and stays `confirmed` | pass |
| 6 | **Recovery and revocation:** an active person's authenticator is reset (reason prompt, confirmation): factors and sessions are gone and onboarding restarts; another active person is deactivated through the panel and is `suspended` with no sessions | pass |
| 7 | **Recent-authenticator prompt on page load:** a stale check when opening the page asks for a code (instead of a generic error) and then shows the list | pass |

## Defects the browser tests found (both fixed, both would have shipped otherwise)

1. After an invitation, the onboarding queue did not refresh: the new person was invisible until the page was reloaded. The panel now reloads after an invitation.
2. With a stale authenticator check on opening the page, the panel showed a generic load error instead of the recovery prompt. The load path now asks for a code and retries.

Test-authoring issues found and fixed (not product defects): the framework's dev route announcer exposes `role=alert` on every page, so error detection uses the application's own error element; the team-roles list also shows the same names, so onboarding rows are selected explicitly.

## Not covered

An invitation e-mail delivered to a real inbox; the hosted Auth CAPTCHA and SMTP; mobile and tablet layouts; Hindi; a hosted deployment. The scenarios use one browser (Chromium). Last-administrator protection is proven at the database level (suite 10), not in the browser.
