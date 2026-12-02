import { brand, Button, Icon, L, LanguageLink } from '@hms/ui';
import type { Catalog, HospitalPublicSettings, PublicEntry } from '../lib/live';
import { demoPublic } from '../lib/live';
import { principalDoctor } from '../lib/principal-doctor';
import { publicMedia } from '../lib/media';
import { PrincipalDoctor } from './principal-doctor';
import { MediaCarousel } from './media-community';
import { HospitalCopy } from './hospital-copy';
import { ApprovedMedia } from './approved-media';
import { HealthCardRow } from './health-library';
import { WhatsAppContact } from './whatsapp';
import type { ReactNode } from 'react';
import Image from 'next/image';
import { headers } from 'next/headers';

export async function Homepage({
  catalog,
  entries,
  settings: s,
  faq,
}: {
  catalog: Catalog | null;
  entries: PublicEntry[];
  settings: HospitalPublicSettings;
  faq: ReactNode;
}) {
  const draft =
    process.env.NODE_ENV === 'development' && demoPublic
      ? (await import('../lib/identity-drafts')).identityDrafts()
      : null;
  const blocks = draft?.content.pages.home.blocks;
  const hi = (await headers()).get('x-hms-language') === 'hi';
  const hero = entries.find((e) => e.kind === 'page' && e.slug === 'home-hero');
  const about = entries.find((e) => e.kind === 'page' && e.slug === 'about');
  const facilities = !demoPublic
    ? entries.find((e) => e.kind === 'page' && e.slug === 'facilities')
    : undefined;
  const selected = (items: PublicEntry[]) => items.some(e => e.website?.featured) ? items.filter(e => e.website?.featured) : items;
  const services = demoPublic ? [] : selected(entries.filter((e) => e.kind === 'service')).slice(0, 6);
  const articles = selected(entries
    .filter(
      (e) =>
        e.kind === 'article' && (demoPublic ? !!e.editorial : !!e.author && !!e.reviewer && !!e.lastReviewed),
    ))
    .slice(0, 3);
  const allMedia = await publicMedia();
  const media = !demoPublic && allMedia.some(story => story.featured) ? allMedia.filter(story => story.featured) : allMedia;
  const structured =
    !demoPublic && s.launchReady
      ? {
          '@context': 'https://schema.org',
          '@type': 'Hospital',
          name: s.name || brand.officialName,
          alternateName: s.shortName || brand.shortName,
          address: s.address,
          telephone: s.phone,
          email: s.email,
          url: process.env.NEXT_PUBLIC_WEBSITE_URL,
        }
      : null;
  const shortcuts = [
    {
      icon: 'file',
      en: 'Patient information',
      hi: 'रोगियों के लिए जानकारी',
      hint: 'Prepare for your visit',
      hintHi: 'मुलाकात की तैयारी करें',
      href: '/patient-information',
      enabled: true,
    },
    {
      icon: 'stethoscope',
      en: 'Find a doctor',
      hi: 'चिकित्सक खोजें',
      hint: 'Profiles and consultation details',
      hintHi: 'परिचय और परामर्श की जानकारी',
      href: '/doctors',
      enabled: true,
    },
    {
      icon: 'file',
      en: 'Health library',
      hi: 'स्वास्थ्य जानकारी',
      hint: 'Read health guides',
      hintHi: 'स्वास्थ्य के लेख पढ़ें',
      href: '/health-library',
      enabled: true,
    },
    {
      icon: 'map',
      en: 'Plan your visit',
      hi: 'मुलाकात की योजना',
      hint: 'Contact and directions',
      hintHi: 'संपर्क और रास्ते की जानकारी',
      href: '#home-contact',
      enabled: true,
    },
  ];
  return (
    <div className="homepage">
      {structured && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }}
        />
      )}
      <section className="home-hero" aria-labelledby="home-title">
        <div className="site-container home-hero-grid">
          <div className="home-hero-copy">
            <p className="home-kicker">
              <L
                en={demoPublic ? 'Patient-centred healthcare in Sasaram' : brand.officialName}
                hi={demoPublic ? 'सासाराम में रोगी-केंद्रित स्वास्थ्य सेवा' : brand.hindiName}
              />
            </p>
            <h1 id="home-title">
              {demoPublic ? (
                <>
                  <L en="Care you can trust." hi="भरोसे के साथ देखभाल।" />
                  <span>
                    <L en="Closer to home." hi="आपके अपने शहर में।" />
                  </span>
                </>
              ) : (
                <L en={hero?.title || brand.officialName} hi={hero?.titleHi || brand.hindiName} />
              )}
            </h1>
            <p className="home-hero-description">
              {demoPublic ? (
                <L
                  en="Thoughtful medical care, clear communication and compassionate patient support."
                  hi="संवेदनशील देखभाल, स्पष्ट संवाद और रोगियों के लिए सहानुभूतिपूर्ण सहयोग।"
                />
              ) : (
                <L
                  en={hero?.body || hero?.summary || s.description || 'Doctor profiles and information to plan your visit.'}
                  hi={hero?.bodyHi || hero?.summaryHi || 'चिकित्सकों का परिचय और मुलाकात की योजना के लिए जानकारी।'}
                />
              )}
            </p>
            <div className="home-hero-actions">
              <Button href="#home-contact" variant="secondary">
                <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
              </Button>
            </div>
          </div>
          <ApprovedMedia
            slot="home-hero"
            allowIllustration={false}
            className="home-authorized-photo"
            priority
            fallback={
              <div className="home-brand-panel">
                <div className="home-brand-symbol" aria-hidden="true">
                  <svg viewBox="0 0 200 200">
                    <circle cx="100" cy="100" r="88" />
                    <circle cx="100" cy="100" r="66" />
                    <path d="M100 29v142M29 100h142" />
                  </svg>
                  <Image src={brand.logos.symbolWhite} width={96} height={96} alt="" unoptimized />
                </div>
                <p>
                  <L en={brand.officialName} hi={brand.hindiName} />
                </p>
                {demoPublic && (
                  <span className="home-location">
                    <Icon name="map" size={16} />
                    <L en="Sasaram · Rohtas · Bihar" hi="सासाराम · रोहतास · बिहार" />
                  </span>
                )}
                <small>
                  <L
                    en="Clear information. A thoughtful next step."
                    hi="स्पष्ट जानकारी। सही दिशा में अगला कदम।"
                  />
                </small>
              </div>
            }
          />
        </div>
      </section>
      <nav
        className="site-container home-shortcuts"
        aria-label={hi ? 'रोगियों के लिए उपयोगी लिंक' : 'Patient shortcuts'}
      >
        {shortcuts.map((a) => {
          const content = (
            <>
              <Icon name={a.icon} size={22} />
              <span>
                <strong>
                  <L en={a.en} hi={a.hi} />
                </strong>
                <small>
                  <L en={a.hint} hi={a.hintHi} />
                </small>
              </span>
              <span className="shortcut-arrow" aria-hidden="true">
                ↗
              </span>
            </>
          );
          return a.enabled ? (
            <LanguageLink key={a.en} href={a.href}>
              {content}
            </LanguageLink>
          ) : (
            <button type="button" key={a.en} disabled>
              {content}
            </button>
          );
        })}
      </nav>
      <div className="home-principal" id="home-doctor">
        <PrincipalDoctor doctor={principalDoctor(catalog, entries)} />
      </div>
      {(blocks || about) && (
        <section className="home-about home-section site-container">
          <div>
            <p className="home-kicker">
              <L en="About the hospital" hi="अस्पताल के बारे में" />
            </p>
            <h2>
              <L en="Healthcare with a personal approach" hi="अपनापन लिए स्वास्थ्य देखभाल" />
            </h2>
            <LanguageLink className="home-text-link" href="/about">
              <L en="Get to know RM Hospital" hi="आरएम हॉस्पिटल के बारे में जानें" />{' '}
              <span aria-hidden="true">→</span>
            </LanguageLink>
          </div>
          <div>
            <p>
              <HospitalCopy
                en={blocks?.introduction.en || about?.summary || ''}
                hi={blocks?.introduction.hi || about?.summaryHi}
              />
            </p>
            {!blocks && about?.body && (
              <p className="home-about-philosophy">
                <L en={about.body} hi={about.bodyHi} />
              </p>
            )}
          </div>
        </section>
      )}
      <section className="home-services home-section" id="home-services">
        <div className="site-container">
          <div className="home-section-title">
            <div>
              <p className="home-kicker">
                <L en="Medical services" hi="चिकित्सा सेवाएँ" />
              </p>
              <h2>
                <L en="How we can help" hi="आपकी सहायता के लिए" />
              </h2>
            </div>
            {services.length > 0 && (
              <LanguageLink className="home-text-link" href="/services">
                <L en="Explore services" hi="सेवाएँ देखें" /> →
              </LanguageLink>
            )}
          </div>
          {services.length ? (
            <div className="home-service-grid">
              {services.map((e) => (
                <LanguageLink href={`/services/${e.slug}`} key={e.slug} className="home-service">
                  <Icon name="stethoscope" size={26} />
                  <h3>
                    <L en={e.title} hi={e.titleHi} />
                  </h3>
                  <p>
                    <L en={e.summary || ''} hi={e.summaryHi} />
                  </p>
                  <span aria-hidden="true">→</span>
                </LanguageLink>
              ))}
            </div>
          ) : (
            <div className="home-service-pending">
              <Icon name="stethoscope" size={30} />
              <div>
                <h3>
                  <L en="Confirm the care you need" hi="अपनी ज़रूरत की सेवा की पुष्टि करें" />
                </h3>
                <p>
                  <L
                    en="Contact the hospital to discuss the care you need and plan your visit."
                    hi="अपनी ज़रूरत की देखभाल और मुलाकात की योजना के लिए अस्पताल से संपर्क करें।"
                  />
                </p>
              </div>
              <LanguageLink href="#home-contact" className="home-text-link">
                <L en="Ask the hospital" hi="अस्पताल से पूछें" /> →
              </LanguageLink>
            </div>
          )}
        </div>
      </section>
      <MediaCarousel stories={media} autoPlay />
      <section className="home-facilities home-section site-container">
        <div className="home-facilities-copy">
          <p className="home-kicker">
            <L en="Hospital facilities" hi="अस्पताल की सुविधाएँ" />
          </p>
          <h2>
            <L
              en={facilities?.title || 'Know what to expect before you visit'}
              hi={facilities?.titleHi || 'आने से पहले ज़रूरी जानकारी लें'}
            />
          </h2>
          <p>
            <L
              en={
                facilities?.summary ||
                'Contact the hospital to confirm facilities and any support you may need during your visit.'
              }
              hi={
                facilities?.summaryHi ||
                'मुलाकात के दौरान ज़रूरी सुविधाओं और सहायता की पुष्टि के लिए अस्पताल से संपर्क करें।'
              }
            />
          </p>
          <LanguageLink className="home-text-link" href="/facilities">
            <L en="Facility information" hi="सुविधाओं की जानकारी" /> →
          </LanguageLink>
        </div>
        <ApprovedMedia
          slot="home-facilities"
          allowIllustration={false}
          className="home-facility-photo"
          fallback={
            <div className="home-facility-note">
              <Icon name="map" size={28} />
              <h3>
                <L en="Plan with confidence" hi="जानकारी लेकर योजना बनाएँ" />
              </h3>
              <p>
                <L
                  en={
                    blocks?.patientSupport.en ||
                    'Confirm visit timings, charges and support arrangements before travelling.'
                  }
                  hi={blocks?.patientSupport.hi || 'आने से पहले समय, शुल्क और सहायता की व्यवस्था की पुष्टि करें।'}
                />
              </p>
              <LanguageLink href="/patient-information">
                <L en="Patient information" hi="रोगियों के लिए जानकारी" /> →
              </LanguageLink>
            </div>
          }
        />
      </section>
      <section className="home-guide home-section">
        <div className="site-container">
          <div className="home-section-title">
            <div>
              <p className="home-kicker">
                <L en="Planning your visit" hi="मुलाकात की तैयारी" />
              </p>
              <h2>
                <L en="A clear path to your appointment" hi="अपॉइंटमेंट की सरल प्रक्रिया" />
              </h2>
            </div>
            <LanguageLink className="home-text-link" href="/booking-guide">
              <L en="Read the booking guide" hi="बुकिंग की प्रक्रिया पढ़ें" /> →
            </LanguageLink>
          </div>
          <ol>
            {[
              [
                'Choose your doctor',
                'Browse available profiles and consultation information.',
                'चिकित्सक चुनें',
                'उपलब्ध परिचय और परामर्श की जानकारी देखें।',
              ],
              [
                'Check an available time',
                'When booking is open, select a slot and verify your mobile.',
                'उपलब्ध समय देखें',
                'बुकिंग खुलने पर समय चुनें और मोबाइल का सत्यापन करें।',
              ],
              [
                'Review and confirm',
                'Check the details and policies. Rely on the confirmation shown by the hospital system.',
                'जाँचें और पुष्टि करें',
                'विवरण और नीतियाँ पढ़ें। अस्पताल की प्रणाली में दिखाई गई पुष्टि को मानें।',
              ],
              [
                'Prepare for your visit',
                'Follow confirmed visit instructions and bring relevant previous records.',
                'मुलाकात की तैयारी करें',
                'पुष्ट निर्देशों के अनुसार आएँ और संबंधित पुराने रिकॉर्ड साथ लाएँ।',
              ],
            ].map(([title, text, hi, textHi], i) => (
              <li key={title}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                <h3>
                  <L en={title} hi={hi} />
                </h3>
                <p>
                  <L en={text} hi={textHi} />
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      {articles.length > 0 && (
        <section className="home-health home-section site-container">
          <div className="home-section-title">
            <div>
              <p className="home-kicker">
                <L en="Health library" hi="स्वास्थ्य जानकारी" />
              </p>
              <h2>
                <L en="Information for everyday health" hi="रोज़मर्रा के स्वास्थ्य की जानकारी" />
              </h2>
            </div>
            <LanguageLink className="home-text-link" href="/health-library">
              <L en="Explore the library" hi="स्वास्थ्य जानकारी पढ़ें" /> →
            </LanguageLink>
          </div>
          <HealthCardRow entries={articles} allEntries={entries} />
        </section>
      )}
      {(demoPublic || entries.some((e) => e.kind === 'faq')) && (
        <section className="home-faq home-section site-container">
          <div>
            <p className="home-kicker">
              <L en="Common questions" hi="आम सवाल" />
            </p>
            <h2>
              <L en="Before your visit" hi="अस्पताल आने से पहले" />
            </h2>
            <LanguageLink className="home-text-link" href="/faq">
              <L en="All questions & answers" hi="सभी सवाल और जवाब" /> →
            </LanguageLink>
          </div>
          {faq}
        </section>
      )}
      <section className="home-contact home-section" id="home-contact">
        <div className="site-container home-contact-grid">
          <div>
            <p className="home-kicker">
              <L en="Contact & directions" hi="संपर्क और रास्ता" />
            </p>
            <h2>
              <L en="We're here to help you plan." hi="आपकी मुलाकात की योजना में साथ।" />
            </h2>
            <p>
              <L
                en="Speak to the hospital about your visit, current services or directions."
                hi="मुलाकात, वर्तमान सेवाओं या रास्ते की जानकारी के लिए अस्पताल से संपर्क करें।"
              />
            </p>
            <div className="home-contact-actions">
              {s.phone && (
                <a className="btn btn-primary" href={`tel:${s.phone}`}>
                  <Icon name="phone" size={19} />
                  <L en="Call hospital" hi="अस्पताल को कॉल करें" />
                </a>
              )}
              <WhatsAppContact inline />
            </div>
          </div>
          <dl>
            <div>
              <dt>
                <L en="Visit us" hi="हमारा पता" />
              </dt>
              <dd>
                {s.address ? (
                  <L
                    en={s.address}
                    hi={draft ? 'रौज़ा रोड, विद्यासागर स्कूल के पास, सासाराम, रोहतास, बिहार' : s.address}
                  />
                ) : (
                  <L
                    en="Contact the hospital for the confirmed address."
                    hi="पुष्ट पते के लिए अस्पताल से संपर्क करें।"
                  />
                )}
              </dd>
            </div>
            {s.phone && (
              <div>
                <dt>
                  <L en="Phone" hi="फ़ोन" />
                </dt>
                <dd>
                  <a href={`tel:${s.phone}`}>{s.phone}</a>
                </dd>
              </div>
            )}
            {s.email && (
              <div>
                <dt>
                  <L en="Email" hi="ईमेल" />
                </dt>
                <dd>
                  <a href={`mailto:${s.email}`}>{s.email}</a>
                </dd>
              </div>
            )}
            {s.hours && (
              <div>
                <dt>
                  <L en="Visiting information" hi="मुलाकात का समय" />
                </dt>
                <dd>{s.hours}</dd>
              </div>
            )}
            {draft && (
              <div>
                <dt>
                  <L en="Consultation hours" hi="परामर्श का समय" />
                </dt>
                <dd>
                  {draft.master.hospital.doctorConsultationSchedule.value.start}–
                  {draft.master.hospital.doctorConsultationSchedule.value.end}
                  <br />
                  <L en="Weekly closing: Saturday" hi="साप्ताहिक अवकाश: शनिवार" />
                </dd>
              </div>
            )}
            <div>
              <dt>
                <L en="Directions" hi="रास्ते की जानकारी" />
              </dt>
              <dd>
                <LanguageLink href="/contact">
                  <L en="Contact and visit details" hi="संपर्क और मुलाकात की जानकारी" /> →
                </LanguageLink>
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}
