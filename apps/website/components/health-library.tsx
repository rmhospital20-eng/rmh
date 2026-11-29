import Image from 'next/image';
import { Button, Icon } from '@hms/ui';
import { demoPublic, hospitalName, type PublicEntry } from '../lib/live';
import { siteUrl, portalUrl } from '../lib/config';
import { healthCard, bodySections, healthDate } from '../lib/health-presentation';
import { HealthCard, HealthExplorer, HealthPicture, HealthContents } from './health-explorer';

const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
export async function HealthCardRow({
  entries,
  allEntries,
}: {
  entries: PublicEntry[];
  allEntries: PublicEntry[];
}) {
  const cards = await Promise.all(entries.map((e) => healthCard(e, allEntries)));
  return cards.length ? (
    <div className="health-card-grid">
      {cards.map((c) => (
        <HealthCard key={c.slug} card={c} />
      ))}
    </div>
  ) : (
    <p>Reviewed patient articles will appear here after clinical approval.</p>
  );
}
export async function HealthLibraryHub({
  entries,
  mode = 'library',
  initialSeason = '',
}: {
  entries: PublicEntry[];
  mode?: 'library' | 'blog';
  initialSeason?: string;
}) {
  const cards = await Promise.all(
    entries.filter((e) => e.kind === 'article').map((e) => healthCard(e, entries)),
  );
  const featured = cards[0],
    blog = mode === 'blog',
    name = blog ? 'RM Health Journal' : 'Health library';
  const canonical = new URL(`/en/${blog ? 'blog' : 'health-library'}`, siteUrl).href;
  return (
    <div className="health-hub" lang="en">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: json({
            '@context': 'https://schema.org',
            '@type': blog ? 'Blog' : 'CollectionPage',
            name,
            url: canonical,
            inLanguage: 'en',
            mainEntity: {
              '@type': 'ItemList',
              itemListElement: cards.map((c, i) => ({
                '@type': 'ListItem',
                position: i + 1,
                url: new URL(`/en/health-library/${c.slug}`, siteUrl).href,
                name: c.title,
              })),
            },
          }),
        }}
      />
      <section className="health-hub-hero">
        <div className="site-container">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <a href="/">Home</a>
            <span>/</span>
            <span>{blog ? 'Blog' : 'Health library'}</span>
          </nav>
          <div className="health-hero-grid">
            <div className="health-hero-copy">
              <p className="eyebrow">{name}</p>
              <h1>
                {blog ? (
                  <>
                    Better health,
                    <br />
                    <em>one good read at a time.</em>
                  </>
                ) : (
                  <>
                    Clear answers.
                    <br />
                    <em>Healthier everyday choices.</em>
                  </>
                )}
              </h1>
              <p>
                {blog
                  ? 'Seasonal stories, everyday care and answers to the questions families ask most.'
                  : 'Understand common symptoms, discover practical prevention and know when it’s time to ask for help.'}
              </p>
              <div className="health-hero-links">
                <a className="btn btn-primary" href="#library-browser">
                  {blog ? 'Explore the journal' : 'Explore health topics'}
                </a>
                <a href={blog ? '/health-library' : '/blog'}>
                  {blog ? 'Visit the health library' : 'Visit our health journal'}
                </a>
              </div>
              <div className="health-local-context">
                <Icon name="map" size={17} />
                <span>For families in Sasaram, Rohtas and beyond</span>
              </div>
            </div>
            {featured && (
              <article className="health-featured">
                <a href={`/health-library/${featured.slug}`}>
                  <HealthPicture card={featured} priority />
                  <div className="health-featured-copy">
                    <span className="health-featured-label">
                      {featured.season === 'Winter' ? 'The winter edit' : 'Featured guide'}
                    </span>
                    <h2>{featured.title}</h2>
                    <div className="health-featured-meta">
                      <span>{featured.category}</span>
                      <span>{featured.minutes} min read</span>
                    </div>
                  </div>
                </a>
              </article>
            )}
          </div>
        </div>
      </section>
      <div className="site-container">
        <nav className="health-season-guides" aria-label="Seasonal reading collections">
          {[
            ['Winter', 'Winter wellbeing', 'Colds, coughs and caring for children'],
            ['Monsoon', 'Monsoon essentials', 'Mosquito prevention and safer hydration'],
            ['Year-round', 'Everyday health', 'Small steps, informed decisions'],
          ].map(([season, title, description]) => (
            <a key={season} href={`/${blog ? 'blog' : 'health-library'}?season=${season}#library-browser`}>
              <span className="health-collection-icon">
                <Icon
                  name={season === 'Winter' ? 'shield' : season === 'Monsoon' ? 'calendar' : 'stethoscope'}
                  size={23}
                />
              </span>
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
            </a>
          ))}
        </nav>
        {demoPublic && (
          <p className="health-editorial-status">
            <Icon name="file" size={16} />
            <span>Editorial preview · sourced educational drafts awaiting clinical review.</span>
          </p>
        )}
        <HealthExplorer cards={cards} initialSeason={initialSeason} />
        <section className="health-reading-note">
          <div>
            <p className="eyebrow">Read with confidence</p>
            <h2>
              A useful starting point.
              <br />A conversation when you need it.
            </h2>
          </div>
          <div>
            <p>
              Each guide separates everyday care from warning signs, answers common questions and links to its
              source material. It helps you prepare for a consultation; it cannot diagnose your symptoms or
              replace personal medical advice.
            </p>
            <a href="/doctors">Find the right doctor for your visit</a>
          </div>
        </section>
      </div>
    </div>
  );
}

export async function HealthArticlePage({
  entry,
  entries,
  language,
}: {
  entry: PublicEntry;
  entries: PublicEntry[];
  language: 'en' | 'hi';
}) {
  const card = await healthCard(entry, entries),
    editorial = demoPublic ? entry.editorial : undefined;
  const sections =
    editorial?.sections || bodySections(language === 'hi' ? entry.bodyHi || entry.body : entry.body);
  const contentLanguage = language === 'hi' && entry.bodyHi ? 'hi' : 'en';
  const canonical = new URL(`/${contentLanguage}/health-library/${entry.slug}`, siteUrl).href;
  const related = entries
    .filter((e) => e.kind === 'article' && e.slug !== entry.slug)
    .sort((a, b) => Number(b.category === entry.category) - Number(a.category === entry.category))
    .slice(0, 3);
  const author = entry.author || hospitalName,
    published = entry.publishedAt || undefined;
  const modified = editorial?.updated || entry.lastReviewed || entry.updatedAt || undefined;
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BlogPosting',
        headline: contentLanguage === 'hi' ? entry.titleHi || entry.title : entry.title,
        description: contentLanguage === 'hi' ? entry.summaryHi || entry.summary : entry.summary,
        mainEntityOfPage: canonical,
        url: canonical,
        inLanguage: language === 'hi' && entry.bodyHi ? 'hi-IN' : 'en-IN',
        articleSection: entry.category,
        author: { '@type': 'Organization', name: author, url: new URL('/about', siteUrl).href },
        publisher: { '@type': 'Organization', name: hospitalName, url: siteUrl },
        ...(card.image ? { image: [new URL(card.image, siteUrl).href] } : {}),
        ...(published ? { datePublished: published } : {}),
        ...(modified ? { dateModified: modified } : {}),
        ...(editorial
          ? {
              citation: editorial.sources.map((s) => s.url),
              keywords: editorial.tags.filter((t) => !/[\u0900-\u097f]/.test(t)).join(', '),
            }
          : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: new URL('/en', siteUrl).href },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Health library',
            item: new URL('/en/health-library', siteUrl).href,
          },
          { '@type': 'ListItem', position: 3, name: entry.title, item: canonical },
        ],
      },
    ],
  };
  return (
    <div className="health-article-page" lang={language === 'hi' && entry.bodyHi ? 'hi' : 'en'}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json(schema) }} />
      <header className="health-article-header site-container">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <a href="/">Home</a>
          <span>/</span>
          <a href="/health-library">Health library</a>
          <span>/</span>
          <span>{entry.category || 'Patient information'}</span>
        </nav>
        <p className="eyebrow">
          {entry.category || 'Patient information'}
          {editorial ? ` · ${editorial.season}` : ''}
        </p>
        <h1>{language === 'hi' ? entry.titleHi || entry.title : entry.title}</h1>
        <p className="health-article-lede">
          {language === 'hi' ? entry.summaryHi || entry.summary : entry.summary}
        </p>
        <div className="health-article-byline">
          <span>By {author}</span>
          <span>{card.minutes} min read</span>
          {card.updated && (
            <span>
              {card.pending ? 'Draft updated' : 'Reviewed'}{' '}
              <time dateTime={card.updated}>{healthDate(card.updated)}</time>
            </span>
          )}
        </div>
        <p className={`health-review-label ${card.pending ? 'pending' : 'reviewed'}`}>
          <Icon name={card.pending ? 'file' : 'shield'} size={16} />
          {card.pending
            ? 'Clinical review pending · educational preview'
            : `Clinical review: ${entry.reviewer}`}
        </p>
        {language === 'hi' && !entry.bodyHi && (
          <p className="health-language-note" lang="hi">
            यह लेख अभी अंग्रेज़ी में उपलब्ध है। चिकित्सकीय रूप से स्वीकृत हिंदी संस्करण बाद में जोड़ा जाएगा।
          </p>
        )}
      </header>
      <div className="site-container health-article-layout">
        <aside className="health-article-sidebar">
          <HealthContents
            links={[
              ...(editorial ? [{ id: 'quick-answer', title: 'The short answer' }] : []),
              ...sections.map((s) => ({ id: s.id, title: s.title })),
              ...(editorial
                ? [
                    { id: 'urgent-help', title: 'When to get urgent help' },
                    { id: 'questions', title: 'Common questions' },
                    { id: 'references', title: 'Sources & further reading' },
                  ]
                : []),
            ]}
          />
          <div className="health-article-support">
            <Icon name="stethoscope" size={26} />
            <h3>Questions about your health?</h3>
            <p>A personal consultation can help put symptoms in context.</p>
            <Button href={`${portalUrl}/book`}>Book an appointment</Button>
          </div>
        </aside>
        <article className="health-article-body">
          {card.image && (
            <figure className="health-article-figure">
              <div>
                <Image
                  src={card.image}
                  alt={card.imageAlt}
                  fill
                  sizes="(max-width: 760px) 100vw, 760px"
                  preload
                  style={{ objectFit: 'cover' }}
                />
              </div>
              {editorial && <figcaption>Illustrative image · created for health education</figcaption>}
            </figure>
          )}
          {editorial && (
            <section className="health-quick-answer" id="quick-answer">
              <h2 className="eyebrow">The short answer</h2>
              <p>{editorial.answer}</p>
            </section>
          )}
          {sections.map((s) => (
            <section className="health-copy-section" id={s.id} key={s.id}>
              <h2>{s.title}</h2>
              {s.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {s.bullets && (
                <ul>
                  {s.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              )}
              {editorial && s.sources && (
                <p className="health-section-sources">
                  Sources:{' '}
                  {s.sources.map((n, i) => (
                    <span key={n}>
                      {i > 0 && ', '}
                      <a href={`#reference-${n}`}>{editorial.sources[n - 1]?.title.split(' — ')[0]}</a>
                    </span>
                  ))}
                </p>
              )}
            </section>
          ))}
          {editorial && (
            <>
              <section id="urgent-help" className="health-urgent-help">
                <Icon name="alert" size={23} />
                <div>
                  <h2>When to get urgent help</h2>
                  <p>{editorial.warning}</p>
                </div>
              </section>
              <section className="health-article-faq" id="questions">
                <h2>Common questions</h2>
                {editorial.faqs.map((f) => (
                  <details key={f.question}>
                    <summary>
                      {f.question}
                      <Icon name="down" size={17} />
                    </summary>
                    <p>{f.answer}</p>
                  </details>
                ))}
              </section>
              <section className="health-references" id="references">
                <p className="eyebrow">Sources & further reading</p>
                <h2>Where this guidance comes from</h2>
                <p>
                  This original educational summary draws on the sources below. Source material was consulted
                  on {healthDate(editorial.updated)}; clinical review of this draft is pending. Links may
                  contain guidance specific to another country.
                </p>
                <ol>
                  {editorial.sources.map((s, i) => (
                    <li id={`reference-${i + 1}`} key={s.url}>
                      <a href={s.url} target="_blank" rel="noopener noreferrer">
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
          <div className="health-article-disclaimer">
            <Icon name="shield" size={20} />
            <p>
              General information only. Your symptoms, age, pregnancy, medicines and existing conditions can
              change the advice you need. Online booking and callbacks are for planned care, not emergencies.
            </p>
          </div>
          <div className="health-article-end">
            <span>Continue exploring</span>
            <a href="/health-library">Back to the health library</a>
            <a href="/blog">More from the health journal</a>
          </div>
        </article>
      </div>
      <section className="site-container health-related">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Keep reading</p>
            <h2>More useful reads</h2>
          </div>
        </div>
        <HealthCardRow entries={related} allEntries={entries} />
      </section>
    </div>
  );
}
