'use client';
import { useEffect, useState } from 'react';
import { Brand, Button, Field, L } from '@hms/ui';
type Display = {
  updatedAt: string;
  doctors: {
    doctor: string;
    room: string | null;
    nowServing: { token: string; state: string }[];
    next: string[];
    waiting: number;
  }[];
};
export function PairedDisplay() {
  const [data, setData] = useState<Display | null>(null),
    [secret, setSecret] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const refresh = async () => {
    const r = await fetch('/api/display', { cache: 'no-store', credentials: 'same-origin' });
    const j = await r.json();
    if (!r.ok) {
      setData(null);
      throw new Error(j.error);
    }
    setData(j);
    setError('');
  };
  useEffect(() => {
    void refresh()
      .catch(() => {})
      .finally(() => setReady(true));
    const t = setInterval(() => void refresh().catch((e) => setError(e.message)), 10000);
    return () => clearInterval(t);
  }, []);
  return (
    <main id="main" className="waiting-display">
      <Brand href="/" />
      <h1>
        <L en="Please wait for your token" hi="कृपया अपने टोकन की प्रतीक्षा करें" />
      </h1>
      {error && <p role="alert">{error}</p>}
      {ready && !data && (
        <form
          className="surface ops-panel stack display-pairing"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            try {
              const r = await fetch('/api/display', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ secret }),
                credentials: 'same-origin',
              });
              const j = await r.json();
              if (!r.ok) throw new Error(j.error);
              setSecret('');
              await refresh();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Display unavailable.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>
            <L en="Pair waiting-room display" hi="प्रतीक्षालय डिस्प्ले जोड़ें" />
          </h2>
          <p>
            <L
              en="Ask reception for a display credential. Staff sign-in is not needed on this device."
              hi="रिसेप्शन से डिस्प्ले अनुमति लें। इस उपकरण पर कर्मचारी लॉगिन की आवश्यकता नहीं है।"
            />
          </p>
          <Field label="Display credential">
            <input
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              maxLength={64}
            />
          </Field>
          <Button disabled={busy || secret.length !== 64} type="submit">
            <L en={'Pair display'} />
          </Button>
        </form>
      )}
      {data && (
        <>
          <p className="waiting-note">
            <L en="Updated" hi="अद्यतन" /> {new Date(data.updatedAt).toLocaleTimeString()}
          </p>
          <div className="waiting-grid">
            {data.doctors.map((d, i) => (
              <section className="waiting-card" key={i}>
                <h2>
                  {d.doctor}
                  {d.room ? ` · ${d.room}` : ''}
                </h2>
                <p className="waiting-label">
                  <L en="Now" hi="अभी" />
                </p>
                <p className="waiting-now">{d.nowServing.map((n) => n.token).join(' ') || '—'}</p>
                <p className="waiting-label">
                  <L en="Next" hi="अगला" /> ({d.waiting})
                </p>
                <p className="waiting-next">{d.next.join(' ') || '—'}</p>
              </section>
            ))}
          </div>
          <Button
            variant="secondary"
            onClick={async () => {
              await fetch('/api/display', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'logout' }),
              });
              setData(null);
            }}
          >
            <L en={'Disconnect display'} />
          </Button>
        </>
      )}
    </main>
  );
}
