/* Privacy-first PWA: no authenticated response or patient data is ever cached. */
// Branding release rajnish-20261201: update this worker and purge legacy hms-* caches on activation.
const OFFLINE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RM Hospital Portal is offline</title><style>body{font:16px system-ui;background:#F2F8FA;color:#0A3054;margin:0;display:grid;place-items:center;min-height:100vh}main{max-width:380px;padding:28px;border-top:6px solid #028E91;background:#fff;border-radius:12px}b{display:block;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#33485A}h1{color:#0A3054}a{display:inline-block;background:#017478;color:white;padding:12px 18px;border-radius:10px;text-decoration:none}a:focus-visible{outline:3px solid #0A3054;outline-offset:2px}</style><main><b>RM Hospital Portal</b><h1>You're offline</h1><p>Reconnect to access the hospital workspace. For privacy, patient records and payment information are not stored offline.</p><p>Use your hospital's approved downtime procedure for urgent care.</p><a href="/login">Reconnect and sign in</a></main></html>`;
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('hms-')) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
// Only the sign-in page and signed-in workspaces are part of the PWA (keep in sync with lib/pwa.ts).
// Booking, cancellation, recovery and every other page are left to the browser untouched.
const PWA_PATH = /^\/(login|doctor|staff|admin)(\/|$)/;
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !PWA_PATH.test(url.pathname)) return;
  event.respondWith(
    fetch(req, { cache: 'no-store' }).catch(
      () =>
        new Response(OFFLINE, {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        }),
    ),
  );
});
