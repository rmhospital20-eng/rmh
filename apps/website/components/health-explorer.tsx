'use client';
import { useState, useEffect } from 'react';
import Image from 'next/image';
import { Icon, L } from '@hms/ui';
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
    <nav aria-label="On this page">
      <details className="health-contents" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <span>In this guide</span>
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
  return (
    <div className={`health-picture ${card.image ? '' : 'health-picture-placeholder'}`}>
      {card.image ? (
        <Image
          src={card.image}
          alt={card.imageAlt}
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
      <a href={`/health-library/${card.slug}`} className="health-card-link">
        <HealthPicture card={card} />
        <div className="health-card-body">
          <div className="health-card-meta">
            <span>{card.category}</span>
            <span>{card.minutes} min read</span>
          </div>
          <h3>{card.title}</h3>
          <p>{card.summary}</p>
          <span className="health-card-read">
            <L en="Read the guide" hi="लेख पढ़ें" />
          </span>
        </div>
      </a>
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
      words.every((w) => `${c.title} ${c.summary} ${c.tags.join(' ')}`.toLocaleLowerCase().includes(w)),
  );
  const clear = () => {
    setQuery('');
    setCategory('All topics');
    setSeason('All seasons');
  };
  return (
    <section className="health-browser" id="library-browser">
      <div className="health-browser-heading">
        <div>
          <p className="eyebrow">
            <L en="Knowledge for everyday life" hi="रोज़मर्रा के स्वास्थ्य की जानकारी" />
          </p>
          <h2>
            <L en="Find your next useful read" hi="अपने काम का लेख खोजें" />
          </h2>
        </div>
        <span className="health-results-count" role="status" aria-live="polite">
          {visible.length} {visible.length === 1 ? 'guide' : 'guides'}
        </span>
      </div>
      <div className="health-search-row">
        <label className="health-search">
          <Icon name="search" size={20} />
          <span className="sr-only">Search health articles</span>
          <input
            type="search"
            placeholder="Search symptoms, food habits or seasonal care"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className="health-season-filter">
          <span>Season</span>
          <select value={season} onChange={(e) => setSeason(e.target.value)}>
            {['All seasons', 'Winter', 'Monsoon', 'Summer', 'Year-round'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="health-topic-filters" role="group" aria-label="Filter articles by topic">
        {categories.map((c) => (
          <button type="button" key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      {visible.length ? (
        <div className="health-card-grid">
          {visible.map((c) => (
            <HealthCard key={c.slug} card={c} />
          ))}
        </div>
      ) : (
        <div className="health-empty">
          <Icon name="search" size={30} />
          <h3>No guides match these filters</h3>
          <p>Try a broader topic or choose another season.</p>
          <button type="button" onClick={clear}>
            Clear search and filters
          </button>
        </div>
      )}
      <p className="health-search-privacy">
        Your search stays on this page. It does not provide a diagnosis.
      </p>
    </section>
  );
}
