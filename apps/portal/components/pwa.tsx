'use client';
import { Brand, Icon, L } from '@hms/ui/english';
import { useEffect, useState } from 'react';
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export function PortalPWA() {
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
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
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
          <span className="portal-product-name">Hospital workspace</span>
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
              Install app
            </button>
          )}
        </div>
      </header>
      {help && (
        <div className="pwa-help" role="status">
          <strong>Install on your device</strong>
          <p>
            <L en="Android / desktop: use the browser menu and select Install app or Add to Home screen if available. iPhone / iPad: in Safari, tap Share, then Add to Home Screen. The public hospital website remains a normal website." />
          </p>
          <button onClick={() => setHelp(false)}>Close</button>
        </div>
      )}
    </>
  );
}
