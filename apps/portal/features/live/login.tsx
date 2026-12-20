'use client';
import { LoginVisual } from '../../components/login-visual';
import { useState } from 'react';
import { Brand, Button, Field, Notice, L, brand } from '@hms/ui';
import { api, message } from './client';
import { Captcha } from './captcha';
function confirmReason(reason?: string) {
  switch (reason) {
    case 'CODE_INVALID':
      return 'That code is not correct. Check it with the administrator who verified you.';
    case 'CODE_LOCKED':
      return 'Too many wrong attempts. Ask the administrator to verify your identity again.';
    case 'CODE_EXPIRED':
    case 'INVITATION_EXPIRED':
      return 'The code or invitation has expired. Ask the administrator to start again.';
    case 'AAL2_REQUIRED':
      return 'Verify your authenticator code first.';
    case 'FACTOR_COUNT':
      return 'Exactly one authenticator must be registered. Ask the administrator for help.';
    default:
      return 'Your identity has not been verified by an administrator yet.';
  }
}
function homeFor(roles: string[]) {
  return roles.includes('super_admin')
    ? '/admin/overview'
    : roles.includes('doctor')
      ? '/doctor/overview'
      : '/staff/overview';
}
export function LiveLogin({ websiteUrl }: { websiteUrl: string }) {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [showPassword, setShowPassword] = useState(false),
    [code, setCode] = useState(''),
    [captcha, setCaptcha] = useState(''),
    [reset, setReset] = useState(0),
    [factor, setFactor] = useState<{ factorId: string; secret?: string; qr?: string } | null>(null),
    // '' = normal sign-in; 'confirm' = invitee must enter the code given by the verifying administrator; 'waiting' = confirmed, awaiting approval.
    [stage, setStage] = useState<'' | 'confirm' | 'waiting'>(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    setError('');
    try {
      if (!factor && !stage) {
        const login = await api<{
          roles?: string[];
          mfaRequired?: boolean;
          onboardingState?: string | null;
        }>('auth/login', {
          email,
          password,
          captchaToken: captcha,
        });
        setPassword('');
        // Authenticator not required by the hospital's security policy: the session already has staff access.
        if (login.roles) {
          window.location.replace(homeFor(login.roles));
          return;
        }
        // Being onboarded and the hospital does not require an authenticator: straight to the confirmation code.
        if (login.mfaRequired === false) {
          // Onboarding is already complete but there is still no access here: not a code problem.
          if (login.onboardingState === 'active')
            throw new Error(
              'Your account is active but has no access to this hospital workspace. Contact the administrator.',
            );
          setStage(login.onboardingState === 'confirmed' ? 'waiting' : 'confirm');
          setCode('');
          return;
        }
        setFactor(await api('auth/mfa', {}));
      } else if (stage === 'confirm') {
        const result = await api<{ ok: boolean; reason?: string }>('auth/onboarding-confirm', { code });
        if (!result.ok) throw new Error(confirmReason(result.reason));
        setStage('waiting');
        setCode('');
      } else if (factor) {
        const context = await api<{ roles?: string[]; staff?: boolean }>('auth/mfa-verify', {
          factorId: factor.factorId,
          code,
        });
        if (context.staff === false || !context.roles) {
          // Verified authenticator, but no approved staff onboarding yet: the access decision is the database's.
          setStage('confirm');
          setCode('');
          return;
        }
        window.location.replace(homeFor(context.roles));
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setCaptcha('');
      setReset((v) => v + 1);
    }
  }
  // After the password step the form shows a code box: an authenticator code, or the confirmation code for new staff.
  const codeStep = !!factor || stage !== '';
  return (
    <main id="main" className="login-shell">
      <div className="login-art">
        <Brand
          name={process.env.NEXT_PUBLIC_HOSPITAL_NAME || brand.officialName}
          href={websiteUrl}
          tone="white"
        />
        <div className="login-message">
          <span className="eyebrow">
            <L en="Secure workforce portal" />
          </span>
          <h1>
            <L en="Connected teams. Better care." />
          </h1>
          <p>
            <L en="Sign in with your hospital-issued account. Access is determined by your assigned role and branch." />
          </p>
          <LoginVisual />
        </div>
        <small>
          <L en="For authorized hospital personnel only" />
        </small>
      </div>
      <div className="login-form-wrap">
        <form
          className="login-form stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="mobile-login-brand">
            <Brand name={process.env.NEXT_PUBLIC_HOSPITAL_NAME || brand.officialName} href={websiteUrl} />
          </div>
          <span className="eyebrow">
            <L en={'Secure staff sign-in'} />
          </span>
          <h2>{stage ? 'Confirm your identity' : factor ? 'Verify your identity' : 'Welcome back.'}</h2>
          <p>
            {stage === 'waiting'
              ? 'Your identity is confirmed. An administrator must now approve your access. You will be able to sign in after that.'
              : stage === 'confirm'
                ? 'Enter the 8-digit confirmation code given to you in person by the administrator who verified your identity.'
                : factor
                  ? 'Enter the code from your authenticator app to continue.'
                  : 'Use your hospital-issued account to access your workspace.'}
          </p>
          {!codeStep ? (
            <>
              <Field label="Work email">
                <input
                  type="email"
                  placeholder="you@hospital.org"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field label="Password">
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </Field>
              <Captcha onToken={setCaptcha} resetKey={reset} />
            </>
          ) : (
            <>
              {factor?.secret && !stage && (
                <Notice>
                  First-time MFA setup: in an authenticator app, add a time-based account using this setup
                  key. Keep it private. <code className="setup-secret">{factor.secret}</code>
                </Notice>
              )}
              {stage !== 'waiting' && (
                <Field
                  label={stage === 'confirm' ? '8-digit confirmation code' : '6-digit authenticator code'}
                >
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern={stage === 'confirm' ? '[0-9]{8}' : '[0-9]{6}'}
                    maxLength={stage === 'confirm' ? 8 : 6}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </Field>
              )}
            </>
          )}
          {error && (
            <div role="alert" className="form-error">
              {error}
            </div>
          )}
          {stage !== 'waiting' && (
            <Button
              type="submit"
              disabled={
                busy || (!codeStep && !captcha) || (codeStep && code.length !== (stage === 'confirm' ? 8 : 6))
              }
            >
              {busy
                ? 'Please wait…'
                : stage === 'confirm'
                  ? 'Confirm identity'
                  : factor
                    ? 'Verify & sign in'
                    : 'Sign in'}
            </Button>
          )}
          {codeStep && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={async () => {
                await api('auth/logout', {}).catch(() => {});
                window.location.reload();
              }}
            >
              <L en="Start again" />
            </Button>
          )}
          <div className="login-foot">
            <a href="/book">
              <L en="Patient appointment booking" />
            </a>
            <a href={websiteUrl}>
              <L en="Return to website" />
            </a>
          </div>
          <a href="/forgot-password">
            <L en="Forgot your password?" />
          </a>
          <Notice>
            <L en="Accounts are provisioned by the hospital." />
          </Notice>
        </form>
      </div>
    </main>
  );
}
