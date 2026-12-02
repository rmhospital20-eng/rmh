import { PatientLanguageBar } from '../components/patient-language';
import { ImageGuard } from '@hms/ui/image-guard';
import { brand, faviconLinks } from '@hms/ui';
import type { Metadata, Viewport } from 'next';
import '@hms/ui/styles.css';
import './portal.css';
import './booking-refresh.css';
import './login-refresh.css';
import './website-management.css';
export const metadata: Metadata = {
  title: { default: brand.portalName, template: `%s | ${brand.portalName}` },
  description: `${brand.officialName} management portal. Secure hospital operations and patient services.`,
  robots: { index: false, follow: false },
  icons: { icon: faviconLinks },
};
export const viewport: Viewport = { themeColor: brand.colors.navy, width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <ImageGuard />
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {process.env.NODE_ENV !== 'production' && (
          <div className="local-environment">
            Local development · synthetic data only · external providers disabled
          </div>
        )}
        <PatientLanguageBar />
        {children}
      </body>
    </html>
  );
}
