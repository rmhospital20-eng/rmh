import { PageHero } from './page-hero';
import { ApprovedMedia } from './approved-media';
import { brand, Button, Icon, SectionHeading, Notice, L } from '@hms/ui';
import {
  publicCatalog,
  publicContent,
  publicSettings,
  contentPath,
  demoPublic,
  type PublicEntry,
} from '../lib/live';
import { portalUrl } from '../lib/config';
import { DoctorDirectory } from './directory';
import { CallbackForm } from './callback';
import { HealthLibraryHub, HealthArticlePage, HealthCardRow } from './health-library';
import { notFound } from 'next/navigation';
const money = (p: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(p / 100);
const help = [
  ['Choose your doctor', 'Browse published profiles and check current availability.', '', ''],
  ['Select a date and time', 'Choose an available slot and verify your mobile number.', '', ''],
  ['Review and confirm', 'Check your details, fee and policies before confirming.', '', ''],
];
const questions = [
  [
    'How can I book an appointment?',
    'Choose a published doctor and available time, verify your mobile, then review your details and the booking policies. A booking is confirmed only when the hospital system shows it as confirmed.',
    '',
    '',
  ],
  [
    'Can I change or cancel my appointment?',
    'Open Manage appointment with your verified account. Review the available options and cancellation quote. Contact reception for paid transfers, assisted bookings or exceptional circumstances.',
    '',
    '',
  ],
  [
    'Where can I see my records?',
    'Your patient portal shows information released to your authorised account, including prescriptions, documents and billing records. Internal clinical notes are not automatically released.',
    '',
    '',
  ],
  [
    'Is online booking an emergency service?',
    'For an emergency, contact local emergency services or seek urgent care. Do not wait for an appointment confirmation or callback.',
    '',
    '',
  ],
];
function FAQ({ entries = [] }: { entries?: PublicEntry[] }) {
  return (
    <div className="faq-items">
      {questions.map(([q, a, qh, ah]) => (
        <details key={q}>
          <summary>
            <L en={q} hi={qh} />
            <Icon name="down" size={18} />
          </summary>
          <p>
            <L en={a} hi={ah} />
          </p>
        </details>
      ))}
      {entries.map((e) => (
        <details key={e.slug}>
          <summary>
            <L en={e.title} hi={e.titleHi} />
          </summary>
          <p>
            <L en={e.body} hi={e.bodyHi} />
          </p>
        </details>
      ))}
    </div>
  );
}
function ContentCards({
  entries,
  empty = 'Hospital information is awaiting approval and publication.',
}: {
  entries: PublicEntry[];
  empty?: string;
}) {
  return entries.length ? (
    <div className="info-grid">
      {entries.map((c) => (
        <article className="surface info-card" key={`${c.kind}/${c.slug}`}>
          <p className="eyebrow">{c.category || (c.kind === 'service' ? 'Patient care' : 'RM Hospital')}</p>
          <h3>
            <L en={c.title} hi={c.titleHi} />
          </h3>
          <p>
            <L en={c.summary || ''} hi={c.summaryHi} />
          </p>
          {c.kind === 'article' && (
            <small>
              {c.author} · {c.lastReviewed}
            </small>
          )}
          <a className="learn-link" href={contentPath(c)}>
            <L en="Read more" />
          </a>
        </article>
      ))}
    </div>
  ) : (
    <Notice>
      <L en={empty} />
    </Notice>
  );
}
export async function PublicContact() {
  const s = await publicSettings();
  return (
    <div className="contact-experience">
      <div className="contact-details">
        <p className="eyebrow">
          <L en="A little help, whenever you need it" hi="जब ज़रूरत हो, सहायता आपके साथ" />
        </p>
        <h2>
          <L en="Let’s plan your visit." hi="आइए, आपकी मुलाकात तय करें।" />
        </h2>
        <p className="contact-intro">
          <L
            en="Have a question about appointments, timings or your next visit? Our reception team is a good place to start."
            hi="अपॉइंटमेंट, समय या अगली मुलाकात के बारे में प्रश्न है? रिसेप्शन की टीम से शुरुआत करें।"
          />
        </p>
        <dl className="contact-detail-list">
          <div>
            <dt>
              <Icon name="map" />
              <L en="Visit us" hi="हमारा पता" />
            </dt>
            <dd>{s.address || 'Contact reception for the verified address.'}</dd>
            {s.address && (
              <dd>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.mapQuery || s.address)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <L en="Get directions" />
                </a>
              </dd>
            )}
          </div>
          <div>
            <dt>
              <Icon name="phone" />
              <L en="Speak with reception" hi="रिसेप्शन से बात करें" />
            </dt>
            <dd>
              {s.phone ? (
                <a href={`tel:${s.phone.replace(/[^+\d]/g, '')}`}>{s.phone}</a>
              ) : (
                'Contact information is awaiting publication.'
              )}
            </dd>
            {s.email && (
              <dd>
                <a href={`mailto:${s.email}`}>{s.email}</a>
              </dd>
            )}
          </div>
          <div>
            <dt>
              <Icon name="clock" />
              <L en="Opening hours" />
            </dt>
            <dd>{s.hours || 'Contact reception to confirm timings.'}</dd>
          </div>
        </dl>
        <div className="contact-inline-actions">
          <Button href={`${portalUrl}/book`} icon="calendar">
            <L en="Book appointment" />
          </Button>
          <a href={`${portalUrl}/manage-booking`}>
            <L en="Manage appointment" />
          </a>
        </div>
      </div>
      <CallbackForm demo={demoPublic} portalUrl={portalUrl} />
    </div>
  );
}
export async function LiveHome() {
  const [catalog, entries, s] = await Promise.all([publicCatalog(), publicContent(), publicSettings()]);
  const hero = entries.find((c) => c.kind === 'page' && c.slug === 'home-hero'),
    banner = entries.find((c) => c.kind === 'landing' && c.slug === 'home-banner');
  const structured = s.launchReady
    ? {
        '@context': 'https://schema.org',
        '@type': 'Hospital',
        name: brand.officialName,
        alternateName: brand.shortName,
        address: s.address,
        telephone: s.phone,
        email: s.email,
        url: process.env.NEXT_PUBLIC_WEBSITE_URL,
      }
    : null;
  return (
    <>
      {structured && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }}
        />
      )}
      <section className="hero">
        <div className="site-container hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">
              <L en={brand.officialName} />
            </span>
            <h1>
              {hero ? (
                <L en={hero.title} hi={hero.titleHi} />
              ) : (
                <>
                  <L en="Your care." />
                  <br />
                  <em>
                    <L en="One clear next step." />
                  </em>
                </>
              )}
            </h1>
            <p>
              {hero?.summary ? (
                <L en={hero.summary} hi={hero.summaryHi} />
              ) : (
                s.description || (
                  <L en="Find your doctor, plan your appointment and keep your care information together." />
                )
              )}
            </p>
            <div className="hero-actions">
              <Button href={`${portalUrl}/book`} icon="calendar">
                <L en={'Book an appointment'} />
              </Button>
              <Button href="/doctors" variant="secondary">
                <L en={'Find a doctor'} />
              </Button>
            </div>
            <p className="hero-support">
              <L en="Appointments · Patient records · Visit support" />
            </p>
          </div>
          <ApprovedMedia
            slot="home-hero"
            className="home-hero-photo"
            priority
            fallback={
              <div className="care-journey-visual" aria-label="Connected patient services">
                <span className="care-journey-mark">
                  <Icon name="heart" size={58} />
                </span>
                <h2>
                  <L en="Care, connected." hi="जुड़ी हुई देखभाल।" />
                </h2>
                <div>
                  <span>
                    <Icon name="calendar" />
                    <L en="Your appointment" hi="आपकी मुलाकात" />
                  </span>
                  <span>
                    <Icon name="stethoscope" />
                    <L en="Your consultation" hi="आपका परामर्श" />
                  </span>
                  <span>
                    <Icon name="file" />
                    <L en="Your records" hi="आपके रिकॉर्ड" />
                  </span>
                </div>
                <p>
                  <L en="A clear view of your next step." hi="आपके अगले कदम की स्पष्ट जानकारी।" />
                </p>
              </div>
            }
          />
        </div>
      </section>
      {banner && (
        <aside className="site-container public-announcement">
          <strong>
            <L en={banner.title} hi={banner.titleHi} />
          </strong>
          <p>
            <L en={banner.summary || ''} hi={banner.summaryHi} />
          </p>
          <a href={contentPath(banner)}>
            <L en="Read more" />
          </a>
        </aside>
      )}
      <section className="quick-panel site-container" aria-label="Patient services">
        {[
          ['calendar', 'Book appointment', 'Choose an available time', `${portalUrl}/book`],
          ['stethoscope', 'Find a doctor', 'Search by name or specialty', '/doctors'],
          ['file', 'Manage appointment', 'View, reschedule or cancel', `${portalUrl}/manage-booking`],
          ['map', 'Plan your visit', 'Contact and directions', '/contact'],
        ].map(([icon, title, desc, href]) => (
          <a href={href} key={title}>
            <span className="icon-tile">
              <Icon name={icon} />
            </span>
            <div>
              <h3>
                <L en={title} />
              </h3>
              <p>
                <L en={desc} />
              </p>
            </div>
          </a>
        ))}
      </section>
      <section className="site-container site-section">
        <SectionHeading
          eyebrow="Our doctors"
          title="Find the right doctor for your visit"
          action={
            <Button href="/doctors" variant="secondary">
              <L en={'All doctors'} />
            </Button>
          }
        />
        <DoctorDirectory doctors={catalog?.doctors || []} compact />
      </section>
      <section className="section-tinted">
        <div className="site-container site-section">
          <SectionHeading eyebrow="Departments and specialties" title="Explore available care" />
          <ContentCards entries={entries.filter((c) => c.kind === 'service')} />
        </div>
      </section>
      <section className="site-container site-section journey-grid">
        <div>
          <SectionHeading eyebrow="Planning your appointment" title="A straightforward path to your visit" />
          <Button href="/booking-guide" variant="secondary">
            <L en={'Booking guide'} />
          </Button>
        </div>
        <div className="journey-steps">
          {help.map(([title, text, th, dh], i) => (
            <div className="journey-step" key={title}>
              <span className="step-number">{i + 1}</span>
              <div>
                <h3>
                  <L en={title} hi={th} />
                </h3>
                <p>
                  <L en={text} hi={dh} />
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="section-tinted">
        <div className="site-container site-section">
          <SectionHeading
            eyebrow="About RM Hospital"
            title="Information you can rely on"
            description="Clear visit information, coordinated appointments and access to your released records."
          />
          <div className="info-grid">
            {[
              ['About the hospital', 'Our approach to patient care', '/about'],
              ['Facilities', 'Verified hospital facilities and visit support', '/facilities'],
              ['Patient information', 'Prepare for your visit', '/patient-information'],
            ].map(([title, text, href]) => (
              <a className="surface info-card" href={href} key={title}>
                <h3>
                  <L en={title} />
                </h3>
                <p>
                  <L en={text} />
                </p>
              </a>
            ))}
          </div>
        </div>
      </section>
      <section className="site-container site-section">
        <SectionHeading
          eyebrow="Health library"
          title="Information for your next visit"
          action={
            <Button href="/health-library" variant="secondary">
              <L en={'Explore library'} />
            </Button>
          }
        />
        <HealthCardRow
          entries={entries.filter((c) => c.kind === 'article').slice(0, 3)}
          allEntries={entries}
        />
      </section>
      <section className="section-tinted">
        <div className="site-container site-section faq-grid">
          <div>
            <SectionHeading eyebrow="Patient support" title="Before you visit" />
            <Button href="/faq" variant="secondary">
              <L en={'All questions'} />
            </Button>
          </div>
          <FAQ entries={entries.filter((c) => c.kind === 'faq').slice(0, 2)} />
        </div>
      </section>
    </>
  );
}
export async function LivePage({
  parts,
  language = 'en',
  season = '',
}: {
  parts: string[];
  language?: 'en' | 'hi';
  season?: string;
}) {
  if (parts.length > 2) notFound();
  const [section, slug] = parts;
  const [catalog, entries, s] = await Promise.all([publicCatalog(), publicContent(), publicSettings()]);
  if (section === 'health-library' || section === 'blog') {
    if (!slug)
      return (
        <HealthLibraryHub
          entries={entries}
          mode={section === 'blog' ? 'blog' : 'library'}
          initialSeason={season}
        />
      );
    const article = entries.find((e) => e.kind === 'article' && e.slug === slug);
    if (!article) notFound();
    return <HealthArticlePage entry={article} entries={entries} language={language} />;
  }
  if (section === 'doctors') {
    if (!slug)
      return (
        <>
          <PageHero
            title="Find a doctor"
            description="Search published profiles and check availability for your visit."
            parts={parts}
          />
          <div className="site-container site-section">
            <DoctorDirectory doctors={catalog?.doctors || []} />
          </div>
        </>
      );
    const d = catalog?.doctors.find((x) => x.slug === slug);
    if (!d) notFound();
    return (
      <>
        <PageHero title={d.name} description={d.specialty} parts={parts} />
        <div className="site-container site-section detail-grid">
          <article className="surface detail-card doctor-profile">
            <ApprovedMedia
              slot={`doctor-${d.slug}`}
              className="doctor-primary-photo"
              fallback={
                <span className="doctor-initials large" aria-hidden="true">
                  {d.name
                    .replace(/^Dr\.?\s*/i, '')
                    .split(' ')
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join('')}
                </span>
              }
            />
            <h2>
              <L en="Professional profile" />
            </h2>
            {d.qualifications && <p>{d.qualifications}</p>}
            {d.registrationNumber && (
              <p>
                <L en="Medical registration" />: {d.registrationNumber}
              </p>
            )}
            {d.experience && <p>{d.experience}</p>}
            {d.bio && <p>{d.bio}</p>}
            {d.interests && (
              <>
                <h3>
                  <L en="Clinical interests" />
                </h3>
                <p>{d.interests}</p>
              </>
            )}
            {d.languages && (
              <p>
                <L en="Languages spoken" />: {d.languages}
              </p>
            )}
            {demoPublic && (
              <p>
                <L en={'Fictional profile for synthetic demonstrations.'} />
              </p>
            )}
          </article>
          <aside className="surface detail-card profile-booking">
            <p className="eyebrow">
              <L en="Plan a consultation" />
            </p>
            <h2>{money(d.feePaise)}</h2>
            <p>
              <L en="Consultation fee" />
            </p>
            {d.schedule?.length ? (
              <ul className="schedule-list">
                {d.schedule.map((v, i) => (
                  <li key={i}>
                    {
                      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
                        v.weekday
                      ]
                    }{' '}
                    <strong>
                      {v.start.slice(0, 5)}–{v.end.slice(0, 5)}
                    </strong>
                  </li>
                ))}
              </ul>
            ) : null}
            <p>{s.address}</p>
            <Button href={`${portalUrl}/book?doctor=${encodeURIComponent(d.slug)}`}>
              <L en={'Check availability'} />
            </Button>
            <p className="text-sm">
              <L en="Current slots are checked when booking. Times may change with clinical priorities." />
            </p>
          </aside>
        </div>
      </>
    );
  }
  if (section === 'contact' && !slug)
    return (
      <>
        <PageHero
          title="Contact and directions"
          description="Plan a visit or reach the right support team."
          parts={parts}
        />
        <section className="site-container site-section">
          <PublicContact />
        </section>
      </>
    );
  const listings: Record<string, string> = {
    services: 'service',
    departments: 'service',
    'health-library': 'article',
    announcements: 'landing',
  };
  const labels: Record<string, string> = {
    services: 'Departments and specialties',
    departments: 'Departments and specialties',
    'health-library': 'Health library',
    announcements: 'Announcements',
  };
  if (listings[section] && !slug) {
    const list = entries.filter((c) => c.kind === listings[section]),
      categories = [...new Set(list.map((c) => c.category || 'Patient information'))];
    return (
      <>
        <PageHero title={labels[section]} parts={parts} />
        <section className="site-container site-section">
          {section === 'health-library' && list.length > 0 ? (
            <>
              <nav className="category-nav" aria-label="Article categories">
                {categories.map((c, i) => (
                  <a key={c} href={`#category-${i}`}>
                    {c}
                  </a>
                ))}
              </nav>
              {categories.map((c, i) => (
                <section id={`category-${i}`} key={c}>
                  <h2>{c}</h2>
                  <ContentCards entries={list.filter((e) => (e.category || 'Patient information') === c)} />
                </section>
              ))}
            </>
          ) : (
            <ContentCards entries={list} />
          )}
        </section>
      </>
    );
  }
  if (section === 'faq' && !slug)
    return (
      <>
        <PageHero title="Frequently asked questions" parts={parts} />
        <section className="site-container site-section reading-width">
          <FAQ entries={entries.filter((c) => c.kind === 'faq')} />
        </section>
      </>
    );
  const entry = entries.find(
    (c) =>
      c.kind === (listings[section] || (section === 'faq' ? 'faq' : 'page')) && c.slug === (slug || section),
  );
  const staticPages: Record<
    string,
    { title: string; description: string; blocks: [string, string, string, string][] }
  > = {
    about: {
      title: 'About RM Hospital',
      description: `${brand.officialName} · patient information and connected outpatient services.`,
      blocks: [
        [
          'Our mission',
          'Make hospital visits easier to understand, with clear information, respectful communication and a coordinated care journey.',
          '',
          '',
        ],
        [
          'Our vision',
          'A hospital experience where people know their next step and can take an informed part in their care.',
          '',
          '',
        ],
        [
          'Patient-care philosophy',
          'We value privacy, understandable communication and appropriate access to your own released information. Ask your care team when instructions or next steps are unclear.',
          '',
          '',
        ],
      ],
    },
    facilities: {
      title: 'Hospital facilities',
      description: 'Verified facilities and patient support information.',
      blocks: [],
    },
    'patient-information': {
      title: 'Patient information',
      description: 'Practical information for a planned outpatient visit.',
      blocks: [
        [
          'Before your visit',
          'Bring your booking confirmation and relevant previous records. Keep a list of current medicines and discuss allergies with your clinician.',
          '',
          '',
        ],
        [
          'Records and support',
          'Use your authorised patient account for released documents. Reception can help with visit administration; clinical questions should go to your care team.',
          '',
          '',
        ],
      ],
    },
    'booking-guide': {
      title: 'Booking guide',
      description: 'Choose, verify, review and confirm your appointment.',
      blocks: help.map(([t, d, th, dh]) => [t, d, th, dh] as [string, string, string, string]),
    },
  };
  const fallback = !slug ? staticPages[section] : null;
  if (!entry && !fallback) notFound();
  const title = entry ? (language === 'hi' ? entry.titleHi || entry.title : entry.title) : fallback!.title;
  const body = entry ? (language === 'hi' ? entry.bodyHi || entry.body : entry.body) : '';
  const relevant = entries
    .filter((c) => c.kind === 'article' && c.slug !== slug && c.category === entry?.category)
    .slice(0, 3);
  return (
    <>
      <PageHero title={title} description={entry?.summary || fallback?.description} parts={parts} />
      <div className="site-container site-section detail-grid">
        <article className="surface detail-card public-copy">
          <ApprovedMedia
            slot={
              entry?.kind === 'article'
                ? `article-${entry.slug}`
                : entry?.kind === 'service'
                  ? `service-${entry.slug}`
                  : `${section}-content`
            }
            className="content-photo"
          />
          {entry?.kind === 'article' && (
            <div className="article-byline">
              <p>
                {entry.author} ·{' '}
                {demoPublic ? (
                  <L en="Clinical review pending" hi="चिकित्सकीय समीक्षा लंबित" />
                ) : (
                  <>
                    <L en="Clinically reviewed by" /> {entry.reviewer}
                  </>
                )}
              </p>
              {(entry.publishedAt || entry.lastReviewed) && (
                <p>
                  <L en="Published" /> {entry.publishedAt?.slice(0, 10)} · <L en="Last reviewed" />{' '}
                  {entry.lastReviewed}
                </p>
              )}
              <Notice>
                <L en={'General information only. Not a substitute for individual medical advice.'} />
              </Notice>
            </div>
          )}
          {body
            ? body
                .split(/\n\s*\n/)
                .filter(Boolean)
                .map((p, i) => (p.startsWith('## ') ? <h2 key={i}>{p.slice(3)}</h2> : <p key={i}>{p}</p>))
            : fallback?.blocks.map(([t, d, th, dh]) => (
                <section key={t}>
                  <h2>
                    <L en={t} hi={th} />
                  </h2>
                  <p>
                    <L en={d} hi={dh} />
                  </p>
                </section>
              ))}
          {section === 'facilities' && entries.some((c) => c.slug.startsWith('facility-')) && (
            <ContentCards
              entries={entries.filter((c) => c.kind === 'page' && c.slug.startsWith('facility-'))}
            />
          )}
          {section === 'facilities' && !entry && !entries.some((c) => c.slug.startsWith('facility-')) && (
            <Notice>
              <L en={'Approved facility information is awaiting publication.'} />
            </Notice>
          )}
          {section === 'about' && (
            <p>
              <a href="/facilities">
                <L en="Explore facilities" />
              </a>{' '}
              ·{' '}
              <a href="/services">
                <L en="Departments and specialties" />
              </a>
            </p>
          )}
        </article>
        <aside className="surface detail-card profile-booking">
          <h2>
            <L en="Plan your visit" />
          </h2>
          <p>
            {s.arrivalInstructions || (
              <L en="Review your confirmation for arrival instructions and contact reception if you need assistance." />
            )}
          </p>
          <div className="stack">
            <Button href={`${portalUrl}/book`}>
              <L en={'Book appointment'} />
            </Button>
            <Button href="/doctors" variant="secondary">
              <L en={'Find a doctor'} />
            </Button>
            <Button href="/contact" variant="secondary">
              <L en={'Contact reception'} />
            </Button>
          </div>
        </aside>
      </div>
      {entry?.kind === 'service' && (
        <section className="site-container site-section">
          <h2>
            <L en="Available doctors" />
          </h2>
          <DoctorDirectory
            doctors={(catalog?.doctors || []).filter(
              (d) =>
                d.departmentId === entry.category || d.specialty.toLowerCase() === entry.title.toLowerCase(),
            )}
          />
          <FAQ entries={entries.filter((c) => c.kind === 'faq' && c.category === entry.slug)} />
        </section>
      )}
      {relevant.length > 0 && entry?.kind === 'article' && (
        <section className="site-container site-section">
          <h2>
            <L en="Related articles" />
          </h2>
          <ContentCards entries={relevant} />
        </section>
      )}
    </>
  );
}
