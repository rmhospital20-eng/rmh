import { PageHero } from './page-hero';
import { ApprovedMedia } from './approved-media';
import { brand, Button, Icon, Notice, L, LanguageLink } from '@hms/ui';
import { publicCatalog, publicContent, publicSettings, contentPath, type PublicEntry } from '../lib/live';
import { DoctorDirectory } from './directory';
import { ContactExperience } from './contact-experience';
import { PatientSupport } from './patient-support';
import { patientQuestions } from '../lib/patient-guidance';
import { EmphasizedText } from './hospital-copy';
import { CareDirectory } from './care-directory';
import { HealthLibraryHub, HealthArticlePage } from './health-library';
import { notFound } from 'next/navigation';
import { principalDoctor } from '../lib/principal-doctor';
import { Homepage } from './homepage';
import { DoctorProfile } from './doctor-profile';
import { HospitalAbout } from './hospital-about';
const help = [
  [
    'Choose your doctor',
    'Browse published profiles and check current availability.',
    'चिकित्सक चुनें',
    'प्रकाशित परिचय और उपलब्ध समय देखें।',
  ],
  [
    'Select a date and time',
    'Choose an available slot and verify your mobile number.',
    'तारीख और समय चुनें',
    'उपलब्ध समय चुनें और मोबाइल का सत्यापन करें।',
  ],
  [
    'Review and confirm',
    'Check your details, fee and policies before confirming.',
    'जाँचें और पुष्टि करें',
    'पुष्टि से पहले विवरण, शुल्क और नीतियाँ पढ़ें।',
  ],
];
const questions = patientQuestions.map((q) => [q.q[0], q.a[0], q.q[1], q.a[1]]);
function FAQ({ entries = [], includeDefault = true }: { entries?: PublicEntry[]; includeDefault?: boolean }) {
  return (
    <div className="faq-items">
      {(includeDefault ? questions : []).map(([q, a, qh, ah]) => (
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
  empty = 'Contact the hospital for more information.',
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
          <LanguageLink className="learn-link" href={contentPath(c)}>
            <L en="Read more" />
          </LanguageLink>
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
  return <ContactExperience />;
}
export async function LiveHome() {
  const [catalog, entries, settings] = await Promise.all([
    publicCatalog(),
    publicContent(),
    publicSettings(),
  ]);
  return (
    <Homepage
      catalog={catalog}
      entries={entries}
      settings={settings}
      faq={
        <FAQ
          entries={entries
            .filter(
              (e) =>
                e.kind === 'faq' &&
                (!entries.some((item) => item.kind === 'faq' && item.website?.featured) ||
                  e.website?.featured),
            )
            .slice(0, 4)}
          includeDefault={false}
        />
      }
    />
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
  if (
    ['patient-information', 'booking-guide'].includes(section) &&
    !slug &&
    !entries.some((e) => e.kind === 'page' && e.slug === section)
  )
    return <PatientSupport booking={section === 'booking-guide'} />;
  if (section === 'about' && !slug)
    return <HospitalAbout entries={entries} doctor={principalDoctor(catalog, entries)} />;
  if (section === 'health-library' || section === 'blog') {
    if (!slug) return <HealthLibraryHub entries={entries} initialSeason={season} language={language} />;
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
    return <DoctorProfile doctor={d} language={language} />;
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
    const list = entries.filter(
      (c) => c.kind === listings[section] && (!c.publishedAt || c.publishedAt <= new Date().toISOString()),
    );
    return (
      <>
        <PageHero title={labels[section]} parts={parts} />
        <section className="site-container site-section">
          <CareDirectory entries={list} announcements={section === 'announcements'} />
        </section>
      </>
    );
  }
  if (section === 'faq' && !slug)
    return (
      <>
        <PageHero title="Frequently asked questions" parts={parts} />
        <section className="site-container site-section reading-width">
          <p>
            <L
              en="Find answers about appointments, payments and visiting the hospital."
              hi="अपॉइंटमेंट, भुगतान और अस्पताल आने से जुड़े प्रश्नों के उत्तर देखें।"
            />
          </p>
          {patientQuestions.map((q) => (
            <section className="faq-group" key={q.q[0]}>
              <h2>
                <L en={q.group[0]} hi={q.group[1]} />
              </h2>
              <div className="faq-items">
                <details>
                  <summary>
                    <L en={q.q[0]} hi={q.q[1]} />
                    <Icon name="down" size={18} />
                  </summary>
                  <p>
                    <L en={q.a[0]} hi={q.a[1]} />
                  </p>
                </details>
              </div>
            </section>
          ))}
          <FAQ entries={entries.filter((c) => c.kind === 'faq')} includeDefault={false} />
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
                  : entry?.kind === 'landing'
                    ? `announcement-${entry.slug}`
                    : `${section}-content`
            }
            className="content-photo"
          />
          {entry?.kind === 'article' && (
            <div className="article-byline">
              <p>
                {entry.author} ·{' '}
                <>
                  <L en="Clinically reviewed by" /> {entry.reviewer}
                </>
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
                .map((p, i) =>
                  p.startsWith('## ') ? (
                    <h2 key={i}>{p.slice(3)}</h2>
                  ) : (
                    <p key={i}>
                      <EmphasizedText text={p} />
                    </p>
                  ),
                )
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
              <L
                en="Ask reception about access, waiting arrangements and the facilities you need for your visit."
                hi="आने-जाने की सुविधा, प्रतीक्षा व्यवस्था और मुलाकात के लिए आवश्यक सुविधाओं के बारे में रिसेप्शन से पूछें।"
              />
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
              (d) => /^[0-9a-f-]{36}$/i.test(entry.category || '') && d.departmentId === entry.category,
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
