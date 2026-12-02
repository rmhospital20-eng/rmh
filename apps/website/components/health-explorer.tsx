'use client';
import { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { Icon, L, LanguageLink, useLanguage, translate } from '@hms/ui';
import type { HealthCardData } from '../lib/health-presentation';

export function HealthContents({ links }: { links: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 761px)');
    const sync = () => setOpen(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return (
    <nav aria-label="On this page / इस पृष्ठ पर">
      <details className="health-contents" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <span>
            <L en="In this guide" hi="इस लेख में" />
          </span>
          <Icon name="down" size={17} />
        </summary>
        <div>
          {links.map((link) => (
            <a key={link.id} href={`#${link.id}`}>
              {link.title}
            </a>
          ))}
        </div>
      </details>
    </nav>
  );
}

export function HealthPicture({ card, priority = false }: { card: HealthCardData; priority?: boolean }) {
  const language = useLanguage();
  return (
    <div className={`health-picture ${card.image ? '' : 'health-picture-placeholder'}`}>
      {card.image ? (
        <Image
          unoptimized={/^\/media\/approved\/[0-9a-f-]{36}\.webp$/i.test(card.image)}
          src={card.image}
          alt={
            language === 'hi'
              ? card.imageAltHi ||
                (card.titleHi ? `लेख के लिए चित्र: ${card.titleHi}` : translate(card.imageAlt, language))
              : card.imageAlt
          }
          fill
          sizes="(max-width: 760px) 100vw, (max-width: 1100px) 50vw, 33vw"
          preload={priority}
          style={{ objectFit: 'cover' }}
        />
      ) : (
        <Icon name="file" size={44} />
      )}
    </div>
  );
}
export function HealthCard({ card }: { card: HealthCardData }) {
  return (
    <article className="health-card">
      <LanguageLink href={`/health-library/${card.slug}`} className="health-card-link">
        <HealthPicture card={card} />
        <div className="health-card-body">
          <div className="health-card-meta">
            <span>
              <L en={card.category} />
            </span>
            <span>
              <L en={`${card.minutes} min read`} hi={`${card.minutes} मिनट में पढ़ें`} />
            </span>
          </div>
          <h3>
            <L en={card.title} hi={card.titleHi} />
          </h3>
          <p>
            <L en={card.summary} hi={card.summaryHi} />
          </p>
          <span className="health-card-read">
            <L en="Read the guide" hi="लेख पढ़ें" />
          </span>
        </div>
      </LanguageLink>
    </article>
  );
}
export function HealthExplorer({
  cards,
  initialSeason = '',
}: {
  cards: HealthCardData[];
  initialSeason?: string;
}) {
  const language = useLanguage();
  const pageSize = 9;
  const [page, setPage] = useState(1);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('All topics'),
    [season, setSeason] = useState(
      ['Winter', 'Monsoon', 'Summer', 'Year-round'].includes(initialSeason) ? initialSeason : 'All seasons',
    );
  const categories = ['All topics', ...new Set(cards.map((c) => c.category))];
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const visible = cards.filter(
    (c) =>
      (category === 'All topics' || category === c.category) &&
      (season === 'All seasons' || season === c.season) &&
      words.every((w) =>
        `${c.title} ${c.titleHi || ''} ${c.summary} ${c.summaryHi || ''} ${c.tags.join(' ')}`
          .toLocaleLowerCase()
          .includes(w),
      ),
  );
  const clear = () => {
    setQuery('');
    setCategory('All topics');
    setSeason('All seasons');
    setPage(1);
  };
  const pageCount = Math.ceil(visible.length / pageSize);
  const start = (page - 1) * pageSize;
  const hasFilters = query !== '' || category !== 'All topics' || season !== 'All seasons';
  const goToPage = (next: number) => {
    setPage(next);
    resultsHeading.current?.focus({ preventScroll: true });
    resultsHeading.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  };
  return (
    <section className="health-browser" id="library-browser">
      <div className="health-browser-heading">
        <div>
          <p className="eyebrow">
            <L en="Knowledge for everyday life" hi="रोज़मर्रा के स्वास्थ्य की जानकारी" />
          </p>
          <h2 ref={resultsHeading} tabIndex={-1}>
            <L en="Find your next useful read" hi="अपने काम का लेख खोजें" />
          </h2>
        </div>
        <span className="health-results-count" role="status" aria-live="polite">
          <L
            en={`${visible.length ? `${start + 1}–${Math.min(start + pageSize, visible.length)} of ` : ''}${visible.length} guides`}
            hi={`${visible.length ? `${start + 1}–${Math.min(start + pageSize, visible.length)} / ` : ''}${visible.length} लेख`}
          />
        </span>
      </div>
      <div className="health-search-row">
        <label className="health-search">
          <Icon name="search" size={20} />
          <span className="sr-only">
            <L en="Search health articles" hi="स्वास्थ्य लेख खोजें" />
          </span>
          <input
            type="search"
            placeholder={language === 'hi' ? 'स्वास्थ्य लेख खोजें' : 'Search health guides'}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="health-select-filter">
          <span className="sr-only">
            <L en="Topic" hi="विषय" />
          </span>
          <select
            aria-label={language === 'hi' ? 'विषय' : 'Topic'}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {translate(c, language)}
              </option>
            ))}
          </select>
        </label>
        <label className="health-select-filter">
          <span className="sr-only">
            <L en="Season" hi="मौसम" />
          </span>
          <select
            aria-label={language === 'hi' ? 'मौसम' : 'Season'}
            value={season}
            onChange={(e) => {
              setSeason(e.target.value);
              setPage(1);
            }}
          >
            {['All seasons', 'Winter', 'Monsoon', 'Summer', 'Year-round'].map((s) => (
              <option key={s} value={s}>
                {translate(s, language)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {hasFilters && (
        <button className="health-clear-filters" type="button" onClick={clear}>
          <L en="Clear filters" hi="फ़िल्टर हटाएँ" />
        </button>
      )}
      {visible.length ? (
        <div className="health-card-grid">
          {visible.slice(start, start + pageSize).map((c) => (
            <HealthCard key={c.slug} card={c} />
          ))}
        </div>
      ) : (
        <div className="health-empty">
          <Icon name="search" size={30} />
          <h3>
            <L en="No guides match these filters" hi="इन फ़िल्टर से कोई लेख नहीं मिला" />
          </h3>
          <p>
            <L en="Try a broader topic or choose another season." hi="दूसरा विषय या मौसम चुनें।" />
          </p>
          <button type="button" onClick={clear}>
            <L en="Clear search and filters" hi="खोज और फ़िल्टर हटाएँ" />
          </button>
        </div>
      )}
      {pageCount > 1 && (
        <nav
          className="health-pagination"
          aria-label={language === 'hi' ? 'स्वास्थ्य जानकारी के पृष्ठ' : 'Health library pages'}
        >
          <button
            type="button"
            disabled={page === 1}
            onClick={() => goToPage(page - 1)}
            aria-label={language === 'hi' ? 'पिछला पृष्ठ' : 'Previous page'}
          >
            ←
          </button>
          {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
            <button
              key={number}
              type="button"
              aria-label={language === 'hi' ? `पृष्ठ ${number}` : `Page ${number}`}
              aria-current={page === number ? 'page' : undefined}
              onClick={() => goToPage(number)}
            >
              {number}
            </button>
          ))}
          <button
            type="button"
            disabled={page === pageCount}
            onClick={() => goToPage(page + 1)}
            aria-label={language === 'hi' ? 'अगला पृष्ठ' : 'Next page'}
          >
            →
          </button>
        </nav>
      )}
      <p className="health-search-privacy">
        <L
          en="Your search stays on this page. It does not provide a diagnosis."
          hi="आपकी खोज इसी पृष्ठ तक सीमित रहती है। इससे निदान नहीं होता।"
        />
      </p>
    </section>
  );
}
