import { demoPublic, hospitalName, publicSettings } from '../lib/live';
import { Brand, Button, Icon, L, LanguageSwitch, LanguageLink } from '@hms/ui';
import { portalUrl } from '../lib/config';
import { LocationMap } from './location-map';
const nav = [
  ['Home', '/'],
  ['About', '/about'],
  ['Doctors', '/doctors'],
  ['Specialties', '/services'],
  ['Health library', '/health-library'],
  ['Blog', '/blog'],
  ['Contact', '/contact'],
];
export async function WebsiteHeader() {
  const settings = await publicSettings();
  return (
    <>
      <div className="utility">
        <div className="site-container utility-inner">
          <span>
            <span className="live-dot" />{' '}
            {demoPublic
              ? 'Design preview · sample doctors and contact details'
              : process.env.NODE_ENV !== 'production'
                ? 'Local development · synthetic data only'
                : settings.hours || 'Patient information and appointments'}
          </span>
          <span className="utility-links">
            <LanguageLink href={`${portalUrl}/manage-booking`}>
              <L en="Manage booking" />
            </LanguageLink>{' '}
            ·{' '}
            <a href="/request-callback">
              <L en="Request callback" />
            </a>{' '}
            ·{' '}
            <a href={`${portalUrl}/login`}>
              <Icon name="lock" size={13} /> <L en="Staff login" />
            </a>
          </span>
        </div>
      </div>
      <header className="site-header">
        <div className="site-container nav-inner">
          <Brand name={settings.name || hospitalName} />
          <nav aria-label="Main navigation" className="desktop-nav">
            {nav.map(([label, href]) => (
              <a key={href} href={href}>
                <L en={label} />
              </a>
            ))}
          </nav>
          <div className="nav-actions">
            <LanguageSwitch />
            <Button href={`${portalUrl}/book`} icon="calendar">
              <L en={'Book appointment'} />
            </Button>
            <details className="mobile-menu">
              <summary aria-label="Open navigation">
                <Icon name="menu" size={24} />
              </summary>
              <nav aria-label="Mobile navigation">
                {nav.map(([label, href]) => (
                  <a key={href} href={href}>
                    <L en={label} />
                  </a>
                ))}
                <a href={`${portalUrl}/login`}>
                  <L en="Staff login" />
                </a>
                <LanguageLink href={`${portalUrl}/manage-booking`}>
                  <L en="Manage booking" />
                </LanguageLink>
                <Button href={`${portalUrl}/book`}>
                  <L en={'Book appointment'} />
                </Button>
              </nav>
            </details>
          </div>
        </div>
      </header>
    </>
  );
}
export async function WebsiteFooter() {
  const settings = await publicSettings();
  return (
    <footer className="footer premium-footer">
      <div className="site-container">
        <div className="footer-invitation">
          <div>
            <span className="eyebrow">
              <L en="Here for your next step" hi="आपके अगले कदम में साथ" />
            </span>
            <h2>
              <L en="Let’s make your visit a little easier." hi="आइए, आपकी मुलाकात आसान बनाएँ।" />
            </h2>
          </div>
          <div className="footer-invitation-actions">
            <Button href={`${portalUrl}/book`} icon="calendar">
              <L en="Book an appointment" />
            </Button>
            <a href="/request-callback">
              <L en="Prefer a callback?" hi="कॉलबैक चाहते हैं?" />
            </a>
          </div>
        </div>
        <div className="footer-grid premium-footer-grid">
          <div className="footer-brand">
            <Brand name={settings.name || hospitalName} tone="white" tagline />
            <p>
              <L
                en="Thoughtful care. Clear information. A more connected hospital experience."
                hi="संवेदनशील देखभाल। स्पष्ट जानकारी। अस्पताल का जुड़ा हुआ अनुभव।"
              />
            </p>
            <a className="footer-patient-link" href={`${portalUrl}/patient`}>
              <Icon name="file" size={17} />
              <L en="Your patient portal" hi="आपका रोगी पोर्टल" />
            </a>
          </div>
          <div className="footer-contact">
            <h3>
              <L en="Visit & contact" hi="मुलाकात और संपर्क" />
            </h3>
            {settings.address && (
              <p className="footer-contact-item">
                <Icon name="map" size={18} />
                <span>{settings.address}</span>
              </p>
            )}
            {settings.phone && (
              <a className="footer-contact-item" href={`tel:${settings.phone.replace(/[^+\d]/g, '')}`}>
                <Icon name="phone" size={17} />
                <span>{settings.phone}</span>
              </a>
            )}
            {settings.email && (
              <a className="footer-contact-item" href={`mailto:${settings.email}`}>
                <Icon name="mail" size={17} />
                <span>{settings.email}</span>
              </a>
            )}
            {settings.hours && (
              <p className="footer-contact-item">
                <Icon name="clock" size={17} />
                <span>{settings.hours}</span>
              </p>
            )}
          </div>
          <div className="footer-quick-links">
            <h3>
              <L en="Helpful links" hi="उपयोगी लिंक" />
            </h3>
            {nav.slice(1, 4).map(([label, href]) => (
              <LanguageLink key={href} href={href}>
                <L en={label} />
              </LanguageLink>
            ))}
            <LanguageLink href={`${portalUrl}/manage-booking`}>
              <L en="Manage appointment" />
            </LanguageLink>
            <LanguageLink href="/health-library">
              <L en="Health library" />
            </LanguageLink>
            <LanguageLink href="/blog">
              <L en="Blog" hi="ब्लॉग" />
            </LanguageLink>
            <LanguageLink href="/faq">
              <L en="FAQs" hi="अक्सर पूछे जाने वाले प्रश्न" />
            </LanguageLink>
            <LanguageLink href={`${portalUrl}/login`}>
              <L en="Staff login" />
            </LanguageLink>
          </div>
          <div className="footer-location">
            <h3>
              <L en="Find us" hi="हमारा स्थान" />
            </h3>
            {settings.address ? (
              <LocationMap query={settings.mapQuery || settings.address} preview={settings.preview} />
            ) : (
              <p>
                <L en="Contact reception for directions." hi="रास्ते के लिए रिसेप्शन से संपर्क करें।" />
              </p>
            )}
          </div>
        </div>
        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()} {settings.name || hospitalName}
          </span>
          <nav aria-label="Hospital policies">
            <LanguageLink href="/policies/privacy">
              <L en="Privacy policy" />
            </LanguageLink>
            <LanguageLink href="/policies/terms">
              <L en="Terms and conditions" />
            </LanguageLink>
            <LanguageLink href="/policies/refund">
              <L en="Cancellation & refunds" hi="रद्दीकरण और धनवापसी" />
            </LanguageLink>
          </nav>
        </div>
        {settings.preview && (
          <p className="footer-placeholder-note">
            Local design preview · fictional doctor profiles and placeholder contact details. Replace before
            publication.
          </p>
        )}
        <p className="footer-emergency">
          <L
            en="Online booking is for planned visits. For an emergency, contact local emergency services."
            hi="ऑनलाइन बुकिंग नियोजित मुलाकात के लिए है। आपात स्थिति में स्थानीय आपात सेवा से संपर्क करें।"
          />
        </p>
      </div>
    </footer>
  );
}
