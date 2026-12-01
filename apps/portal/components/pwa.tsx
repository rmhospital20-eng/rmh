'use client';
import { Brand, Icon, L } from '@hms/ui';
import { useEffect, useState, useRef } from 'react';
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export function PortalPWA() {
  const waiting = useRef<ServiceWorker | null>(null);
  const [update, setUpdate] = useState(false);
  const [prompt, setPrompt] = useState<InstallEvent | null>(null),
    [standalone, setStandalone] = useState(false),
    [offline, setOffline] = useState(false),
    [help, setHelp] = useState(false);
  useEffect(() => {
    const installed = () =>
      setStandalone(
        window.matchMedia('(display-mode: standalone)').matches ||
          !!(navigator as Navigator & { standalone?: boolean }).standalone,
      );
    const online = () => setOffline(!navigator.onLine);
    const before = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallEvent);
    };
    const done = () => {
      setStandalone(true);
      setPrompt(null);
      setHelp(false);
    };
    installed();
    online();
    window.addEventListener('beforeinstallprompt', before);
    window.addEventListener('appinstalled', done);
    window.addEventListener('online', online);
    window.addEventListener('offline', online);
    if ('serviceWorker' in navigator && window.isSecureContext)
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          const check = () => {
            if (reg.waiting) {
              waiting.current = reg.waiting;
              setUpdate(true);
            }
          };
          check();
          reg.addEventListener('updatefound', () => {
            const worker = reg.installing;
            worker?.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) check();
            });
          });
        })
        .catch(() => {});
    return () => {
      window.removeEventListener('beforeinstallprompt', before);
      window.removeEventListener('appinstalled', done);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', online);
    };
  }, []);
  return (
    <>
      <header className="pwa-strip">
        <div className="portal-brand-lockup">
          <Brand href="/login" />
          <span className="portal-product-name">
            <L en={'Hospital workspace'} />
          </span>
        </div>
        <span className="portal-connection">
          <Icon name={offline ? 'alert' : 'shield'} size={15} />
          <L
            en={
              offline
                ? 'Offline · reconnect before making changes'
                : standalone
                  ? 'HMS app · connected'
                  : 'Secure HMS workspace'
            }
          />
        </span>
        <div className="pwa-strip-actions">
          {!standalone && (
            <button
              type="button"
              onClick={async () => {
                if (prompt) {
                  await prompt.prompt();
                  await prompt.userChoice;
                  setPrompt(null);
                } else setHelp((v) => !v);
              }}
            >
              <L en={'Install app'} />
            </button>
          )}
        </div>
      </header>
      {update && (
        <div className="pwa-update" role="status">
          <strong>
            <L en="Update available" />
          </strong>
          <ButtonForUpdate
            onUpdate={() => {
              waiting.current?.postMessage({ type: 'SKIP_WAITING' });
              navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
                once: true,
              });
            }}
          />
        </div>
      )}
      {help && (
        <div className="pwa-help" role="status">
          <strong>
            <L en={'Install on your device'} />
          </strong>
          <p>
            <L en="Android / desktop: use the browser menu and select Install app or Add to Home screen if available. iPhone / iPad: in Safari, tap Share, then Add to Home Screen. The public hospital website remains a normal website." />
          </p>
          <button onClick={() => setHelp(false)}>
            <L en={'Close'} />
          </button>
        </div>
      )}
    </>
  );
}

function ButtonForUpdate({ onUpdate }: { onUpdate: () => void }) {
  return (
    <button type="button" onClick={onUpdate}>
      <L en="Update when ready" />
    </button>
  );
}
