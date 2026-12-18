import { headers } from 'next/headers';
import { publicSettings, publicCatalog } from '../lib/live';
import { brand, Brand, L, LanguageLink } from '@hms/ui';
import { portalUrl } from '../lib/config';
import { patientActions } from '../lib/patient-actions';
import { WebsiteNavigation } from './website-navigation';
import { WhatsAppContact } from './whatsapp';
import { LocationMap } from './location-map';
export async function WebsiteHeader() {
  const [settings, catalog] = await Promise.all([publicSettings(), publicCatalog()]);
  const actions = patientActions(catalog, settings);
  return (
    <header className="site-header public-header">
      <div className="site-container nav-inner">
        <Brand />
        <WebsiteNavigation bookable={actions.book} patientAccess={actions.access} />
      </div>
    </header>
  );
}
export async function WebsiteFooter() {
  const [s, catalog] = await Promise.all([publicSettings(), publicCatalog()]);
  const hi = (await headers()).get('x-hms-language') === 'hi';
  const actions = patientActions(catalog, s);
  return (
    <footer className="footer public-footer">
      <div className="site-container">
        <div className="public-footer-heading">
          <div>
            <p className="home-kicker">
              <L en="Here to help" hi="आपकी सहायता के लिए" />
            </p>
            <h2>
              <L en="Your next step, made clearer." hi="अगले कदम की स्पष्ट जानकारी।" />
            </h2>
          </div>
          <LanguageLink href="/contact">
            <L en="Contact the hospital" hi="अस्पताल से संपर्क करें" /> →
          </LanguageLink>
        </div>
        <div className="public-footer-grid">
          <div className="footer-brand">
            <Brand tone="white" tagline />
            <p>
              <L
                en="Hospital information and visit planning, in one place."
                hi="अस्पताल की जानकारी और मुलाकात की योजना, एक जगह।"
              />
            </p>
          </div>
          <nav aria-label={hi ? 'अस्पताल के लिंक' : 'Hospital links'}>
            <h3>
              <L en="Explore" hi="अस्पताल के बारे में" />
            </h3>
            {[
              ['About us', 'हमारे बारे में', '/about'],
              ['Doctors', 'चिकित्सक', '/doctors'],
              ['Medical services', 'चिकित्सा सेवाएँ', '/services'],
              ['Facilities', 'सुविधाएँ', '/facilities'],
              ['Media & Community', 'मीडिया और समुदाय', '/media-community'],
              ['Health library', 'स्वास्थ्य जानकारी', '/health-library'],
            ].map(([en, hi, href]) => (
              <LanguageLink key={href} href={href}>
                <L en={en} hi={hi} />
              </LanguageLink>
            ))}
          </nav>
          <nav aria-label={hi ? 'रोगियों की सहायता' : 'Patient support'}>
            <h3>
              <L en="Patient support" hi="रोगियों की सहायता" />
            </h3>
            {actions.access && (
              <>
                <LanguageLink href={portalUrl + '/manage-booking'}>
                  <L en="Manage booking" hi="बुकिंग प्रबंधित करें" />
                </LanguageLink>
                <LanguageLink href={portalUrl + '/patient'}>
                  <L en="Patient portal" hi="रोगी पोर्टल" />
                </LanguageLink>
              </>
            )}
            <LanguageLink href="/patient-information">
              <L en="Patient information" hi="रोगियों के लिए जानकारी" />
            </LanguageLink>
            <LanguageLink href="/booking-guide">
              <L en="Booking guide" hi="बुकिंग की प्रक्रिया" />
            </LanguageLink>
            <LanguageLink href="/faq">
              <L en="Questions & answers" hi="सवाल और जवाब" />
            </LanguageLink>
            <LanguageLink href="/contact">
              <L en="Contact & directions" hi="संपर्क और रास्ता" />
            </LanguageLink>
          </nav>
          <div className="public-footer-contact">
            <h3>
              <L en="Visit & contact" hi="मुलाकात और संपर्क" />
            </h3>
            {s.address && (
              <p>
                <L en={s.address} hi={s.address} />
              </p>
            )}
            {s.phone && <a href={'tel:' + s.phone}>{s.phone}</a>}
            {s.email && <a href={'mailto:' + s.email}>{s.email}</a>}
            {Object.entries({
              Facebook: s.facebookUrl,
              YouTube: s.youtubeUrl,
              Instagram: s.instagramUrl,
            }).map(([label, url]) =>
              url ? (
                <a key={label} href={url} target="_blank" rel="noopener noreferrer">
                  {label}
                </a>
              ) : null,
            )}
            {s.hours && <p>{s.hours}</p>}
            {s.whatsapp && <WhatsAppContact inline />}
            {(s.mapQuery || s.address) && <LocationMap query={s.mapQuery || s.address!} compact />}
            {!s.address && !s.phone && (
              <p>
                <L
                  en="Contact the hospital for visit information."
                  hi="मुलाकात की जानकारी के लिए अस्पताल से संपर्क करें।"
                />
              </p>
            )}
          </div>
        </div>
        <div className="public-footer-bottom">
          <span>
            © {new Date().getFullYear()}{' '}
            <L en={s.name || brand.officialName} hi={s.hindiName || brand.hindiName} />
          </span>
          <nav aria-label={hi ? 'अस्पताल की नीतियाँ' : 'Hospital policies'}>
            {[
              ['Privacy policy', 'गोपनीयता नीति', '/policies/privacy'],
              ['Terms & conditions', 'नियम और शर्तें', '/policies/terms'],
              ['Cancellation & refunds', 'रद्दीकरण और धनवापसी', '/policies/refund'],
            ].map(([en, hi, href]) => (
              <LanguageLink key={href} href={href}>
                <L en={en} hi={hi} />
              </LanguageLink>
            ))}
          </nav>
        </div>
        <p className="public-footer-emergency">
          <L
            en="Online booking is for planned visits. For emergencies, contact local emergency services."
            hi="ऑनलाइन बुकिंग नियोजित मुलाकात के लिए है। आपात स्थिति में स्थानीय आपात सेवा से संपर्क करें।"
          />
        </p>
      </div>
    </footer>
  );
}
