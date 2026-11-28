import { ImageGuard } from '@hms/ui/image-guard';
import { publicLive, indexLive, hospitalName, hospitalDescription } from '../lib/live';
import { WhatsAppContact } from '../components/whatsapp';
import type { Metadata } from 'next';
import '@hms/ui/styles.css';
import './website.css';
import { WebsiteHeader, WebsiteFooter } from '../components/chrome';
import { siteUrl } from '../lib/config';
import { brand, faviconLinks } from '@hms/ui';
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: publicLive
      ? `${hospitalName} | ${brand.tagline}`
      : `${brand.shortName} | Hospital website preview`,
    template: publicLive ? `%s | ${hospitalName}` : `%s | ${brand.shortName}`,
  },
  description: publicLive
    ? hospitalDescription
    : `${brand.officialName} website and appointment booking experience for UI review.`,
  robots: { index: indexLive, follow: indexLive },
  icons: { icon: faviconLinks },
  openGraph: {
    siteName: publicLive ? hospitalName : brand.shortName,
    type: 'website',
    locale: 'en_IN',
    images: [
      {
        url: brand.social.openGraph,
        width: brand.social.openGraphSize[0],
        height: brand.social.openGraphSize[1],
        alt: `${brand.officialName} — ${brand.tagline}`,
      },
    ],
  },
  twitter: { card: 'summary_large_image', images: [brand.social.openGraph] },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <ImageGuard />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <WebsiteHeader />
        <main id="main">{children}</main>
        <WebsiteFooter />
        <WhatsAppContact />
      </body>
    </html>
  );
}
