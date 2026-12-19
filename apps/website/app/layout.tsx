import { headers } from 'next/headers';
import { publicSettings, canIndex } from '../lib/live';
import { ImageGuard } from '@hms/ui/image-guard';
import { hospitalName, hospitalDescription } from '../lib/live';
import type { Metadata } from 'next';
import '@hms/ui/styles.css';
import './website.css';
import './premium.css';
import './health-library.css';
import './identity.css';
import './media-community.css';
import './homepage.css';
import './carousel-refinements.css';
import './internal-pages.css';
import { WebsiteHeader, WebsiteFooter } from '../components/chrome';
import { WhatsAppContact } from '../components/whatsapp';
import { siteUrl } from '../lib/config';
import { brand, faviconLinks, LanguageProvider } from '@hms/ui';
const baseMetadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${hospitalName} | ${brand.tagline}`,
    template: `%s | ${hospitalName}`,
  },
  description: hospitalDescription,
  robots: { index: false, follow: false },
  icons: { icon: faviconLinks },
  openGraph: {
    siteName: hospitalName,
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
export async function generateMetadata(): Promise<Metadata> {
  const settings = await publicSettings(),
    index = await canIndex(),
    language = (await headers()).get('x-hms-language') === 'hi' ? 'hi' : 'en';
  return {
    ...baseMetadata,
    robots: { index, follow: index },
    title: {
      default: `${hospitalName} | ${brand.tagline}`,
      template: `%s | ${hospitalName}`,
    },
    description: settings.description || hospitalDescription,
    alternates: { canonical: `/${language}`, languages: { en: '/en', hi: '/hi', 'x-default': '/en' } },
    verification: settings.searchVerification ? { google: settings.searchVerification } : undefined,
  };
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const language = (await headers()).get('x-hms-language') === 'hi' ? 'hi-IN' : 'en-IN';
  const settings = await publicSettings();
  const launchBlocked = process.env.NODE_ENV === 'production' && !settings.launchReady;
  return (
    <html lang={language}>
      <body>
        <LanguageProvider language={language === 'hi-IN' ? 'hi' : 'en'}>
          <ImageGuard />
          <a className="skip-link" href="#main">
            {language === 'hi-IN' ? 'मुख्य सामग्री पर जाएँ' : 'Skip to content'}
          </a>
          {launchBlocked ? (
            <main id="main" className="site-container site-section reading-width">
              <h1>
                {language === 'hi-IN'
                  ? 'अस्पताल की वेबसाइट अभी उपलब्ध नहीं है'
                  : 'The hospital website is temporarily unavailable'}
              </h1>
              <p>
                {language === 'hi-IN'
                  ? 'मुलाकात की सहायता के लिए अपने सामान्य सत्यापित अस्पताल संपर्क का उपयोग करें। आपात स्थिति में स्थानीय आपात सेवा से संपर्क करें।'
                  : 'For visit assistance, use your usual verified hospital contact. For emergencies, contact local emergency services.'}
              </p>
            </main>
          ) : (
            <>
              <WebsiteHeader />
              <main id="main">{children}</main>
              <WebsiteFooter />
              <WhatsAppContact />
            </>
          )}
        </LanguageProvider>
      </body>
    </html>
  );
}
