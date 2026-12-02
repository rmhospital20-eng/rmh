'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { LoopingMediaRail } from './looping-media-rail';
import { LanguageLink, useLanguage, hospitalDisplayText } from '@hms/ui';
import { EmphasizedText } from './hospital-copy';
import {
  filterMedia,
  mediaCategories,
  shareUrl,
  videoEmbedUrl,
  videoWatchUrl,
  type LocalText,
  type MediaClip,
  type MediaImage,
  type MediaStory,
  type MediaVideo,
} from '../lib/media-contract';

const copy = {
  heading: { en: 'Care beyond the hospital', hi: 'अस्पताल से आगे, समुदाय के साथ' },
  archive: { en: 'Media & Community', hi: 'मीडिया और समुदाय' },
  intro: {
    en: 'Media coverage, health awareness programmes and community healthcare initiatives.',
    hi: 'मीडिया कवरेज, स्वास्थ्य जागरूकता कार्यक्रम और सामुदायिक स्वास्थ्य पहल।',
  },
  draft: {
    en: 'Development review · publication approval pending',
    hi: 'विकास समीक्षा · प्रकाशन की स्वीकृति बाकी',
  },
  pending: { en: 'Verification pending', hi: 'सत्यापन बाकी' },
  read: { en: 'Read story', hi: 'पूरा विवरण पढ़ें' },
  back: { en: 'All media & community stories', hi: 'मीडिया और समुदाय के सभी विवरण' },
};
const categoryHi: Record<string, string> = {
  All: 'सभी',
  Newspaper: 'समाचारपत्र',
  Video: 'वीडियो',
  Radio: 'रेडियो',
  'Health Camps': 'स्वास्थ्य शिविर',
  'Community Healthcare': 'सामुदायिक स्वास्थ्य',
};
const dateHi: Record<string, string> = {
  coverage: 'कवरेज की तारीख',
  publication: 'प्रकाशन की तारीख',
  'announced-event': 'घोषित आयोजन',
  'social-share': 'सामाजिक साझा',
  announcement: 'घोषणा का संदर्भ',
  undated: 'बिना तारीख का स्रोत',
};
const dateEn: Record<string, string> = {
  coverage: 'Coverage date',
  publication: 'Publication date',
  'announced-event': 'Announced event',
  'social-share': 'Social share',
  announcement: 'Announcement reference',
  undated: 'Undated source',
};
function useText() {
  const lang = useLanguage();
  return { lang, t: (s: LocalText) => hospitalDisplayText(s[lang]) };
}
export function MediaArtwork({
  image,
  label,
  tone = 'press',
}: {
  image?: MediaImage;
  label: LocalText;
  tone?: 'press' | 'radio' | 'camp';
}) {
  const { lang, t } = useText();
  return (
    <div
      className={`media-artwork ${image?.sample || !image ? `media-artwork-neutral media-artwork-${tone}` : ''}`}
    >
      {image && !image.sample && (
        <Image
          unoptimized={image.sample || /^\/media\/approved\/[0-9a-f-]{36}\.webp$/i.test(image.src)}
          src={image.src}
          width={image.width}
          height={image.height}
          alt={t(image.alt)}
          loading="lazy"
        />
      )}
      {(!image || image.sample) && (
        <span
          className="media-artwork-label"
          role="img"
          aria-label={lang === 'hi' ? `${t(label)} से संबंधित चित्र` : `Coverage artwork: ${t(label)}`}
        >
          <small className="media-artwork-kind">
            {tone === 'radio'
              ? lang === 'hi'
                ? 'रेडियो और जागरूकता'
                : 'Radio & awareness'
              : tone === 'camp'
                ? lang === 'hi'
                  ? 'समुदाय के साथ'
                  : 'In the community'
                : lang === 'hi'
                  ? 'समाचारों में'
                  : 'In the news'}
          </small>
          <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            {tone === 'radio' ? (
              <>
                <rect x="25" y="7" width="14" height="32" rx="7" />
                <path d="M17 29v4a15 15 0 0030 0v-4M32 48v9M22 57h20" />
              </>
            ) : tone === 'camp' ? (
              <>
                <path d="M32 48S10 35 10 22a12 12 0 0122-6 12 12 0 0122 6c0 13-22 26-22 26Z" />
                <path d="M32 22v16M24 30h16" />
              </>
            ) : (
              <>
                <rect x="14" y="9" width="36" height="46" rx="3" />
                <path d="M22 19h20M22 27h20M22 35h9M22 43h20" />
              </>
            )}
          </svg>
        </span>
      )}
    </div>
  );
}
function DisplayDate({ date, type }: { date: string | null; type: string }) {
  const { lang } = useText();
  return (
    <span>
      {(lang === 'hi' ? dateHi : dateEn)[type]}
      {date ? (
        <>
          {' '}
          ·{' '}
          <time dateTime={date}>
            {new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Kolkata',
            }).format(new Date(date + 'T00:00:00+05:30'))}
          </time>
        </>
      ) : null}
    </span>
  );
}
function MediaCard({ story: s, featured = false }: { story: MediaStory; featured?: boolean }) {
  const { lang, t } = useText();
  const date = s.dates.find((d) => d.type === 'coverage') || s.dates[0];
  return (
    <article className={`media-card ${featured ? 'media-featured-card' : ''}`}>
      <MediaArtwork
        image={s.image}
        label={s.title}
        tone={
          s.categories.includes('Radio') ? 'radio' : s.categories.includes('Health Camps') ? 'camp' : 'press'
        }
      />
      <div className="media-card-body">
        <p className="eyebrow">{s.categories.map((c) => (lang === 'hi' ? categoryHi[c] : c)).join(' · ')}</p>
        <h3>
          <LanguageLink href={`/media-community/${s.slug}`}>{t(s.title)}</LanguageLink>
        </h3>
        <p className="media-publisher">{t(s.publisher)}</p>
        {date && (
          <p className="media-date">
            <DisplayDate {...date} />
          </p>
        )}
        <p>
          <EmphasizedText text={t(s.summary)} />
        </p>

        <LanguageLink className="media-text-link" href={`/media-community/${s.slug}`}>
          {t(copy.read)} <span aria-hidden="true">→</span>
        </LanguageLink>
      </div>
    </article>
  );
}
export function MediaCarousel({
  stories,
  related = false,
  autoPlay = false,
}: {
  stories: MediaStory[];
  related?: boolean;
  autoPlay?: boolean;
}) {
  const { lang, t } = useText();
  if (!stories.length) return null;
  return (
    <section
      className={`site-container site-section media-home ${autoPlay ? 'media-auto' : ''}`}
      aria-label={related ? (lang === 'hi' ? 'संबंधित मीडिया' : 'Related media') : t(copy.archive)}
    >
      <div className="media-section-heading">
        <div>
          <p className="eyebrow">{t(copy.archive)}</p>
          <h2>{related ? (lang === 'hi' ? 'संबंधित मीडिया' : 'Related media') : t(copy.heading)}</h2>
          <p>{t(copy.intro)}</p>
        </div>
        <LanguageLink className="media-text-link" href="/media-community">
          {lang === 'hi' ? 'सभी मीडिया विवरण' : 'View all coverage'} →
        </LanguageLink>
      </div>
      <LoopingMediaRail
        stories={stories}
        autoPlay={autoPlay}
        renderCard={(story) => <MediaCard story={story} />}
      />
    </section>
  );
}
export function MediaArchive({ stories }: { stories: MediaStory[] }) {
  const { lang } = useText();
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('All');
  const filtered = filterMedia(stories, category, query, lang),
    featured = stories.find((s) => s.featured);
  return (
    <div className="site-container site-section media-archive">
      {featured && (
        <section className="media-featured">
          <h2>{lang === 'hi' ? 'प्रमुख विवरण' : 'Featured story'}</h2>
          <MediaCard story={featured} featured />
        </section>
      )}
      <section aria-label={lang === 'hi' ? 'मीडिया संग्रह' : 'Media archive'}>
        <h2>{lang === 'hi' ? 'संग्रह देखें' : 'Explore the archive'}</h2>
        <label className="media-search">
          {lang === 'hi' ? 'शीर्षक, सारांश या प्रकाशक खोजें' : 'Search title, summary or publisher'}
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === 'hi' ? 'मीडिया में खोजें…' : 'Search coverage…'}
          />
        </label>
        <div className="media-filters" role="group" aria-label={lang === 'hi' ? 'श्रेणी' : 'Category'}>
          {['All', ...mediaCategories].map((c) => (
            <button type="button" key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>
              {lang === 'hi' ? categoryHi[c] : c}
            </button>
          ))}
        </div>
        <p role="status" className="media-results">
          {lang === 'hi'
            ? `${filtered.length} विवरण`
            : `${filtered.length} ${filtered.length === 1 ? 'story' : 'stories'}`}
        </p>
        {filtered.length ? (
          <div className="media-grid">
            {filtered.map((s) => (
              <MediaCard key={s.slug} story={s} />
            ))}
          </div>
        ) : (
          <div className="media-empty">
            <h3>{lang === 'hi' ? 'कोई विवरण नहीं मिला' : 'No stories to show'}</h3>
            <p>
              {stories.length
                ? lang === 'hi'
                  ? 'कोई दूसरा शब्द या श्रेणी चुनें।'
                  : 'Try another search or category.'
                : lang === 'hi'
                  ? 'स्वीकृत मीडिया विवरण प्रकाशित होने पर यहाँ दिखाई देंगे।'
                  : 'Approved media stories will appear here when published.'}
            </p>
            {stories.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('All');
                }}
              >
                {lang === 'hi' ? 'फ़िल्टर हटाएँ' : 'Clear filters'}
              </button>
            )}
          </div>
        )}
      </section>
      <MediaTimeline stories={stories} />
    </div>
  );
}
export function MediaTimeline({ stories }: { stories: MediaStory[] }) {
  const { lang, t } = useText();
  const entries = stories
    .flatMap((s) => s.timeline.map((entry, i) => ({ ...entry, slug: s.slug, key: s.slug + i })))
    .filter((e) => !/Owner-reported/i.test(e.provenance.en));
  if (!entries.length) return null;
  const years = [...new Set(entries.map((e) => e.date?.slice(0, 4) || 'undated'))].sort().reverse();
  return (
    <section className="media-timeline">
      <h2>{lang === 'hi' ? 'कवरेज का कालक्रम' : 'Coverage timeline'}</h2>
      <p>
        {lang === 'hi'
          ? 'स्रोतों में दिए संदर्भ; ये अस्पताल की स्थापना या कार्यक्रम पूरा होने की तारीखें नहीं हैं।'
          : 'Dated source references; these do not establish the hospital’s founding or completion of an event.'}
      </p>
      {years.map((year) => (
        <div key={year}>
          <h3>{year === 'undated' ? (lang === 'hi' ? 'बिना तारीख' : 'Undated') : year}</h3>
          <ol>
            {entries
              .filter((e) => (e.date?.slice(0, 4) || 'undated') === year)
              .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
              .map((e) => (
                <li key={e.key}>
                  <p className="media-date">
                    <DisplayDate date={e.date} type={e.type} />
                  </p>
                  <LanguageLink href={`/media-community/${e.slug}`}>
                    {t(stories.find((s) => s.slug === e.slug)!.title)}
                  </LanguageLink>
                </li>
              ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
export function ClickToLoadVideo({ video: v }: { video: MediaVideo }) {
  const { lang, t } = useText();
  const [state, setState] = useState<'poster' | 'loading' | 'ready' | 'failed' | 'sample'>('poster');
  const url = v.embed ? videoEmbedUrl(v.id) : null;
  const watch = videoWatchUrl(v.id);
  useEffect(() => {
    if (state !== 'loading') return;
    const timer = setTimeout(
      () => setState((current) => (current === 'loading' ? 'failed' : current)),
      15000,
    );
    return () => clearTimeout(timer);
  }, [state]);
  if (!url)
    return (
      <section className="media-video">
        <h2>{t(v.title)}</h2>
        <p>{t(v.publisher)}</p>
        {watch && (
          <a className="media-text-link" href={watch} target="_blank" rel="noopener noreferrer">
            {lang === 'hi' ? 'YouTube पर देखें' : 'Watch on YouTube'} ↗
          </a>
        )}
      </section>
    );
  return (
    <section className="media-video">
      <h2>{t(v.title)}</h2>
      <p>{t(v.publisher)}</p>
      <div className="media-video-frame">
        {['poster', 'sample', 'failed'].includes(state) && (
          <>
            <MediaArtwork image={v.poster} label={v.title} />
            <div className="media-video-overlay">
              {state === 'poster' ? (
                <button type="button" onClick={() => setState(url ? 'loading' : 'sample')}>
                  {lang === 'hi'
                    ? url
                      ? 'वीडियो लोड करें'
                      : 'वीडियो का नमूना देखें'
                    : url
                      ? 'Load video'
                      : 'Preview video interaction'}{' '}
                  <span aria-hidden="true">▶</span>
                </button>
              ) : (
                <p role="status">
                  {state === 'sample'
                    ? lang === 'hi'
                      ? 'निष्क्रिय स्थानीय नमूना। प्लेबैक और एम्बेड की अनुमति का सत्यापन बाकी है। कोई YouTube कनेक्शन नहीं खोला गया।'
                      : 'Inert local demonstration. Playback and embedding permission remain unverified. No YouTube connection was opened.'
                    : lang === 'hi'
                      ? 'प्लेयर उपलब्ध नहीं है। स्रोत लिंक से वीडियो खोल सकते हैं।'
                      : 'The player could not load. Try the source link below.'}
                </p>
              )}
            </div>
          </>
        )}
        {url && ['loading', 'ready'].includes(state) && (
          <iframe
            src={url}
            title={t(v.title)}
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setState('ready')}
            onError={() => setState('failed')}
          />
        )}
      </div>
      {state === 'loading' && <p role="status">{lang === 'hi' ? 'प्लेयर लोड हो रहा है…' : 'Loading player…'}</p>}
      {state === 'ready' && (
        <p>
          {lang === 'hi'
            ? 'वीडियो नहीं चल रहा? नीचे दिए स्रोत लिंक का उपयोग करें।'
            : 'Video unavailable in the player? Use the source link below.'}
        </p>
      )}
      <p className="media-review-note">
        {lang === 'hi'
          ? 'वीडियो लोड करने पर YouTube से संपर्क होता है। गोपनीयता संवर्धित मोड भी तृतीय पक्ष सेवा है। प्लेबैक की उपलब्धता प्रदाता पर निर्भर है।'
          : 'Loading a video contacts YouTube. Privacy-enhanced mode is still a third-party service. Playback availability depends on the provider.'}
      </p>
      <p className="media-date">
        {v.durationSeconds
          ? `${Math.floor(v.durationSeconds / 60)}:${String(v.durationSeconds % 60).padStart(2, '0')} · ${v.sample ? (lang === 'hi' ? 'स्रोत विवरण के अनुसार; स्वतंत्र पुष्टि बाकी' : 'Source-reported duration; independently unverified') : lang === 'hi' ? 'सत्यापित अवधि' : 'Verified duration'}`
          : lang === 'hi'
            ? 'अवधि उपलब्ध नहीं'
            : 'Duration unavailable'}
        {v.sample ? (lang === 'hi' ? ' · वीडियो अपलोड तारीख अपुष्ट' : ' · Video upload date unverified') : ''}
      </p>
      {watch && (
        <a className="media-text-link" href={watch} target="_blank" rel="noopener noreferrer">
          {lang === 'hi' ? 'YouTube पर स्रोत देखें (नई विंडो)' : 'Watch source on YouTube (new window)'}
        </a>
      )}
    </section>
  );
}
function ClippingSurface({ clip, modal = false }: { clip: MediaClip; modal?: boolean }) {
  const { lang, t } = useText();
  const [scale, setScale] = useState(1),
    viewport = useRef<HTMLDivElement>(null),
    drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  return (
    <div className={`media-viewer ${modal ? 'media-viewer-modal' : ''}`}>
      <div className="media-viewer-controls">
        <button
          type="button"
          disabled={scale <= 1}
          aria-label={lang === 'hi' ? 'छोटा करें' : 'Zoom out'}
          onClick={() => setScale((s) => Math.max(1, s - 0.5))}
        >
          −
        </button>
        <output aria-live="polite">{Math.round(scale * 100)}%</output>
        <button
          type="button"
          disabled={scale >= 4}
          aria-label={lang === 'hi' ? 'बड़ा करें' : 'Zoom in'}
          onClick={() => setScale((s) => Math.min(4, s + 0.5))}
        >
          +
        </button>
        <button
          type="button"
          onClick={() => {
            setScale(1);
            viewport.current?.scrollTo(0, 0);
          }}
        >
          {lang === 'hi' ? 'रीसेट' : 'Reset'}
        </button>
      </div>
      <div
        className="media-viewer-viewport"
        ref={viewport}
        tabIndex={0}
        aria-label={
          lang === 'hi'
            ? 'कतरन; ज़ूम के बाद खींचें या तीर कुंजियों से पैन करें'
            : 'Clipping; after zooming drag or use arrow keys to pan'
        }
        style={{ cursor: scale > 1 ? 'grab' : 'auto', touchAction: 'pan-x pan-y' }}
        onPointerDown={(e) => {
          if (scale === 1 || e.pointerType === 'touch') return;
          const r = e.currentTarget;
          drag.current = { x: e.clientX, y: e.clientY, left: r.scrollLeft, top: r.scrollTop };
          r.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) {
            e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
            e.currentTarget.scrollTop = d.top - (e.clientY - d.y);
          }
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div className="media-viewer-sheet" style={{ width: `${scale * 100}%`, height: `${scale * 100}%` }}>
          <Image
            unoptimized
            src={clip.image.src}
            width={clip.image.width}
            height={clip.image.height}
            alt={t(clip.image.alt)}
            draggable={false}
          />
          {clip.image.sample && (
            <span className="media-viewer-localized">
              <strong>{t(clip.title)}</strong>
              <span>
                {lang === 'hi'
                  ? 'केवल तटस्थ नमूना · मूल कतरन की अनुमति बाकी है'
                  : 'Neutral sample only · Original clipping permission pending'}
              </span>
            </span>
          )}
        </div>
      </div>
      <p className="media-date">{t(clip.attribution)}</p>
      <p>{t(clip.quality)}</p>
    </div>
  );
}
export function NewspaperViewer({ clip }: { clip: MediaClip }) {
  const { lang, t } = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  if (clip.image.sample) return null;
  return (
    <section className="media-newspaper">
      <h2>{t(clip.title)}</h2>
      <ClippingSurface clip={clip} />
      <button type="button" onClick={() => dialog.current?.showModal()}>
        {lang === 'hi' ? 'बड़े दर्शक में खोलें' : 'Open enlarged viewer'}
      </button>
      <dialog
        ref={dialog}
        className="media-dialog"
        aria-label={t(clip.title)}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="media-dialog-header">
          <h2>{t(clip.title)}</h2>
          <button type="button" autoFocus onClick={() => dialog.current?.close()}>
            {lang === 'hi' ? 'बंद करें' : 'Close'} ×
          </button>
        </div>
        <ClippingSurface clip={clip} modal />
      </dialog>
    </section>
  );
}
function MediaShare({ story, origin }: { story: MediaStory; origin: string }) {
  const { lang, t } = useText();
  const [status, setStatus] = useState('');
  const url = shareUrl(origin, story.slug, lang, story.draft),
    title = t(story.title);
  if (!url) return null;
  return (
    <section className="media-share">
      <h2>{lang === 'hi' ? 'यह विवरण साझा करें' : 'Share this story'}</h2>
      {url ? (
        <>
          <div className="media-share-actions">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setStatus(lang === 'hi' ? 'लिंक कॉपी हो गया' : 'Link copied');
                } catch {
                  setStatus(lang === 'hi' ? 'लिंक कॉपी नहीं हो सका' : 'Could not copy link');
                }
              }}
            >
              {lang === 'hi' ? 'लिंक कॉपी करें' : 'Copy link'}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!navigator.share) {
                  setStatus(
                    lang === 'hi'
                      ? 'इस ब्राउज़र में साझा करने की सुविधा उपलब्ध नहीं; लिंक कॉपी करें।'
                      : 'Native sharing is unavailable; copy the link instead.',
                  );
                  return;
                }
                try {
                  await navigator.share({ title, url });
                } catch {
                  setStatus(lang === 'hi' ? 'साझा नहीं किया गया' : 'Not shared');
                }
              }}
            >
              {lang === 'hi' ? 'साझा करें' : 'Share'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {lang === 'hi' ? 'WhatsApp पर साझा करें' : 'Share on WhatsApp'}
            </a>
          </div>
          <p role="status">{status}</p>
        </>
      ) : (
        <p>
          {lang === 'hi'
            ? 'स्वीकृत सार्वजनिक विवरण प्रकाशित होने के बाद साझा करने की सुविधा मिलेगी।'
            : 'Sharing is available after an approved public story is published.'}
        </p>
      )}
    </section>
  );
}
export function MediaStoryPage({
  story: s,
  related,
  origin,
}: {
  story: MediaStory;
  related: MediaStory[];
  origin: string;
}) {
  const { lang, t } = useText();
  return (
    <>
      <div className="site-container site-section media-story">
        <nav className="media-breadcrumbs" aria-label={lang === 'hi' ? 'पृष्ठ पथ' : 'Breadcrumb'}>
          <LanguageLink href="/">{lang === 'hi' ? 'होम' : 'Home'}</LanguageLink>
          <span aria-hidden="true">/</span>
          <LanguageLink href="/media-community">{t(copy.archive)}</LanguageLink>
        </nav>

        <header className="media-story-header">
          <p className="eyebrow">
            {s.categories.map((c) => (lang === 'hi' ? categoryHi[c] : c)).join(' · ')}
          </p>
          <h1>{t(s.title)}</h1>
          <p className="media-lead">
            <EmphasizedText text={t(s.summary)} />
          </p>
          <p>{t(s.publisher)}</p>
        </header>
        <MediaArtwork image={s.image} label={s.title} />
        <article className="media-editorial">
          <h2>{lang === 'hi' ? 'स्रोत से प्राप्त विवरण' : 'About this coverage'}</h2>
          <p>
            <EmphasizedText text={t(s.body)} />
          </p>
          <dl className="media-provenance">
            {s.dates
              .filter((d) => !/Owner-reported|pending|unverified/i.test(d.provenance.en))
              .map((d, i) => (
                <div key={i}>
                  <dt>
                    <DisplayDate {...d} />
                  </dt>
                  {!s.draft && <dd>{t(d.provenance)}</dd>}
                </div>
              ))}
          </dl>
          {s.clips.map((c) => (
            <NewspaperViewer key={c.id} clip={c} />
          ))}
          {s.videos.map((v) => (
            <ClickToLoadVideo key={v.id} video={v} />
          ))}
          {s.categories.includes('Radio') && (
            <p className="media-review-note">
              {lang === 'hi'
                ? 'रिकॉर्डिंग और प्रसारित बातचीत की प्रतिलिपि उपलब्ध नहीं हैं। यह घोषणा कार्यक्रम प्रसारित होने की पुष्टि नहीं करती।'
                : 'No recording or broadcast transcript is available. This announcement does not confirm that the programme aired.'}
            </p>
          )}
          {s.sources.length > 0 && (
            <section className="media-sources">
              <h2>{lang === 'hi' ? 'स्रोत और श्रेय' : 'Sources & attribution'}</h2>
              <ul>
                {s.sources.map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer">
                      {t(source.title)} ↗
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {s.doctorSlug && (
            <LanguageLink className="media-text-link" href={`/doctors/${s.doctorSlug}`}>
              {lang === 'hi' ? 'संबंधित चिकित्सक का परिचय' : 'View associated doctor profile'} →
            </LanguageLink>
          )}
          <MediaShare story={s} origin={origin} />
          <LanguageLink className="media-text-link" href="/media-community">
            ← {t(copy.back)}
          </LanguageLink>
        </article>
      </div>
      <MediaCarousel stories={related} related />
    </>
  );
}
