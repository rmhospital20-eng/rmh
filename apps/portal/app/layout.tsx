import { PatientLanguageBar } from '../components/patient-language';
import { ConfirmHost } from '../components/confirm';
import { ImageGuard } from '@hms/ui/image-guard';
import { brand, faviconLinks } from '@hms/ui';
import type { Metadata, Viewport } from 'next';
import '@hms/ui/styles.css';
import './portal.css';
import './booking-refresh.css';
import './login-refresh.css';
import './website-management.css';
import './workspace-shell.css';
export const metadata: Metadata = {
  title: { default: brand.portalName, template: `%s | ${brand.portalName}` },
  description: `${brand.officialName} management portal. Secure hospital operations and patient services.`,
  robots: { index: false, follow: false },
  icons: { icon: faviconLinks },
};
export const viewport: Viewport = { themeColor: brand.colors.navy, width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script
          // Applies the saved "sidebar collapsed" choice before first paint so the menu does not jump.
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('hms.nav.collapsed')==='1')document.documentElement.classList.add('ws-collapsed')}catch(e){}",
          }}
        />
      </head>
      <body>
        <ImageGuard />
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <PatientLanguageBar />
        {children}
        <ConfirmHost />
      </body>
    </html>
  );
}
