'use client';
import { useRef, useState } from 'react';
import { Button, Field, Notice, L, Icon, hospitalConversion, useLanguage } from '@hms/ui';
import { Captcha } from './captcha';
export function CallbackForm({ demo, portalUrl }: { demo: boolean; portalUrl: string }) {
  const language = useLanguage(),
    lock = useRef(false);
  const [name, setName] = useState(''),
    [phone, setPhone] = useState('+91'),
    [category, setCategory] = useState('appointment'),
    [consent, setConsent] = useState(false),
    [token, setToken] = useState(''),
    [reset, setReset] = useState(0),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [ok, setOk] = useState(false);
  if (demo)
    return (
      <p>
        <L en="Contact the hospital for callback enquiries." hi="कॉलबैक के लिए अस्पताल से संपर्क करें।" />
      </p>
    );
  return (
    <form
      className="callback-form callback-card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        setMsg('');
        setOk(false);
        try {
          if (!demo) {
            const r = await fetch(portalUrl.replace(/\/$/, '') + '/api/public/inquiry', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name, phone, category, consent, token }),
              credentials: 'omit',
              cache: 'no-store',
            });
            const result = await r.json();
            if (!r.ok) throw new Error(result.error || 'Unable to submit');
            hospitalConversion('callback_requested', language);
          }
          setOk(true);
          setMsg(
            demo
              ? 'Preview request recorded locally. No message was sent.'
              : 'Request received. Reception can contact you during working hours.',
          );
          setName('');
          setPhone('+91');
          setConsent(false);
        } catch (e) {
          setMsg(e instanceof Error ? e.message : 'Unable to submit');
        } finally {
          lock.current = false;
          setBusy(false);
          setToken('');
          setReset((x) => x + 1);
        }
      }}
    >
      <header className="callback-card-heading">
        <span className="callback-icon">
          <Icon name="phone" size={21} />
        </span>
        <div>
          <h3>
            <L en="Request a callback" hi="कॉलबैक का अनुरोध" />
          </h3>
          <p>
            <L
              en="Leave a number. We’ll help with the next step."
              hi="अपना नंबर दें। अगला कदम समझने में हम मदद करेंगे।"
            />
          </p>
        </div>
      </header>
      <div className="callback-fields">
        <Field label="Your name">
          <input
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
            placeholder={language === 'hi' ? 'पूरा नाम' : 'Full name'}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Mobile number">
          <input
            type="tel"
            required
            pattern="\+[1-9][0-9]{7,14}"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
      </div>
      <Field label="How can we help?">
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="appointment">
            <L en="Appointments" />
          </option>
          <option value="hours">
            <L en="Opening hours" />
          </option>
          <option value="billing">
            <L en="Billing information" />
          </option>
          <option value="general">
            <L en="General inquiry" />
          </option>
        </select>
      </Field>
      <label className="callback-consent">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>
          <L
            en="I agree to be contacted about this request and acknowledge the"
            hi="मैं इस अनुरोध के बारे में संपर्क और"
          />{' '}
          <a href="/policies/privacy">
            <L en="privacy policy" hi="गोपनीयता नीति" />
          </a>
          <L en="." hi=" को स्वीकार करता/करती हूँ।" />
        </span>
      </label>
      {!demo && (
        <div className="callback-verification">
          <Captcha onToken={setToken} resetKey={reset} />
        </div>
      )}
      <Button type="submit" disabled={busy || !consent || (!demo && !token)} icon="phone">
        <L
          en={busy ? 'Sending request…' : 'Request callback'}
          hi={busy ? 'अनुरोध भेज रहे हैं…' : 'कॉलबैक का अनुरोध करें'}
        />
      </Button>
      <p className="callback-privacy">
        <Icon name="shield" size={14} />
        <L
          en="For general enquiries. Please leave out medical details."
          hi="सामान्य पूछताछ के लिए। चिकित्सा विवरण न दें।"
        />
      </p>
      {msg && <Notice tone={ok ? 'success' : 'warning'}>{msg}</Notice>}
    </form>
  );
}
