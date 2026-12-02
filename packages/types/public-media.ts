/** Public media DTO and strict projection. No source catalogue may be imported here. */
export type LocalText = { en: string; hi: string };
export const mediaCategories = [
  'Newspaper',
  'Video',
  'Radio',
  'Health Camps',
  'Community Healthcare',
] as const;
export type MediaCategory = (typeof mediaCategories)[number];
export type MediaDate = { date: string | null; type: string; provenance: LocalText };
export type MediaImage = { src: string; width: number; height: number; alt: LocalText; sample?: boolean };
export type MediaClip = {
  id: string;
  title: LocalText;
  attribution: LocalText;
  quality: LocalText;
  image: MediaImage;
};
export type MediaVideo = {
  id: string;
  title: LocalText;
  publisher: LocalText;
  poster?: MediaImage;
  embed: boolean;
  durationSeconds?: number;
  sample?: boolean;
};
export type MediaStory = {
  slug: string;
  title: LocalText;
  summary: LocalText;
  body: LocalText;
  publisher: LocalText;
  categories: MediaCategory[];
  dates: MediaDate[];
  order: number;
  featured: boolean;
  draft: boolean;
  provisional: boolean;
  image?: MediaImage;
  social?: MediaImage;
  clips: MediaClip[];
  videos: MediaVideo[];
  sources: { title: LocalText; url: string }[];
  timeline: { date: string | null; type: string; description: LocalText; provenance: LocalText }[];
  doctorSlug?: string;
  relatedSlugs?: string[];
};
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): LocalText => ({ en: str(obj(v).en), hi: str(obj(v).hi) });
const bilingual = (v: LocalText) => !!v.en && !!v.hi;
const approved = (v: Obj) =>
  v.productionApproved === true && v.permissionStatus === 'VERIFIED' && v.privacyStatus === 'VERIFIED';
export const validVideoId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{11}$/.test(v);
export const videoEmbedUrl = (id: string) =>
  validVideoId(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
export const videoWatchUrl = (id: string) =>
  validVideoId(id) ? `https://www.youtube.com/watch?v=${id}` : null;
export function publicSourceUrl(v: unknown) {
  try {
    const u = new URL(str(v));
    return u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !/^(localhost|127\.|\[?::1)/i.test(u.hostname)
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function approvedImage(value: unknown): MediaImage | undefined {
  const v = obj(value),
    src = str(v.src),
    alt = text(v.alt);
  if (
    !approved(v) ||
    !/^\/media\/approved\/[a-zA-Z0-9/_-]+\.(webp|png|jpe?g|avif)$/.test(src) ||
    !bilingual(alt)
  )
    return;
  if (
    typeof v.width !== 'number' ||
    typeof v.height !== 'number' ||
    !Number.isInteger(v.width) ||
    !Number.isInteger(v.height) ||
    v.width < 1 ||
    v.height < 1 ||
    v.width > 20000 ||
    v.height > 20000
  )
    return;
  return { src, width: v.width, height: v.height, alt };
}
export function mediaDate(v: unknown): MediaDate | undefined {
  const d = obj(v),
    date = str(d.date),
    type = str(d.type),
    provenance = text(d.provenance);
  if (
    !['coverage', 'publication', 'announced-event', 'social-share', 'announcement', 'undated'].includes(
      type,
    ) ||
    !bilingual(provenance)
  )
    return;
  if (
    date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  )
    return;
  return { date: date || null, type, provenance };
}
/** Input must already come from hms_public_content, which enforces published + medical review. */
export function projectPublishedMedia(
  entry: unknown,
  doctors: { id: string; slug: string; preview?: boolean }[] = [],
): MediaStory | null {
  const e = obj(entry);
  if (
    e.kind !== 'landing' ||
    e.category !== 'media-community' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(str(e.slug))
  )
    return null;
  let v: Obj;
  try {
    v = obj(JSON.parse(str(e.body)));
  } catch {
    return null;
  }
  if (v.mediaVersion !== 1 || !approved(v) || v.verificationStatus !== 'VERIFIED' || v.provisional === true)
    return null;
  const title = { en: str(e.title), hi: str(e.titleHi) },
    summary = { en: str(e.summary), hi: str(e.summaryHi) },
    body = text(v.editorial),
    publisher = text(v.publisher);
  if (![title, summary, body, publisher].every(bilingual)) return null;
  const categories = list(v.categories).filter((c): c is MediaCategory =>
    mediaCategories.includes(c as MediaCategory),
  );
  if (!categories.length) return null;
  const dates = list(v.dates)
    .map(mediaDate)
    .filter((d): d is MediaDate => !!d);
  const videos: MediaVideo[] = list(v.videos).flatMap((value) => {
    const a = obj(value),
      title = text(a.title),
      publisher = text(a.publisher);
    if (
      !approved(a) ||
      !validVideoId(a.id) ||
      a.availability !== 'VERIFIED' ||
      a.embeddingPermission !== 'VERIFIED' ||
      !bilingual(title) ||
      !bilingual(publisher)
    )
      return [];
    return [
      {
        id: a.id,
        title,
        publisher,
        embed: true,
        poster: approvedImage(a.poster),
        ...(typeof a.durationSeconds === 'number' &&
        Number.isInteger(a.durationSeconds) &&
        a.durationSeconds > 0 &&
        a.metadataStatus === 'VERIFIED'
          ? { durationSeconds: a.durationSeconds }
          : {}),
      },
    ];
  });
  const clips: MediaClip[] = list(v.clips).flatMap((value, i) => {
    const a = obj(value),
      image = approvedImage(a.image),
      title = text(a.title),
      attribution = text(a.attribution),
      quality = text(a.quality);
    return image && [title, attribution, quality].every(bilingual)
      ? [{ id: `clipping-${i + 1}`, image, title, attribution, quality }]
      : [];
  });
  const sources = list(v.sources).flatMap((value) => {
    const a = obj(value),
      url = publicSourceUrl(a.url),
      title = text(a.title);
    return approved(a) && url && bilingual(title) ? [{ url, title }] : [];
  });
  const timeline = list(v.timeline).flatMap((value) => {
    const a = obj(value),
      date = mediaDate(a),
      description = text(a.description);
    return a.productionApproved === true && date && bilingual(description) ? [{ ...date, description }] : [];
  });
  // Only operational IDs supplied by the approved public catalog may establish this link.
  const doctor = doctors.find(
    (d) => d.id === v.associatedDoctorId && !d.preview && /^[0-9a-f-]{36}$/i.test(d.id),
  );
  return {
    slug: str(e.slug),
    title,
    summary,
    body,
    publisher,
    categories: [...new Set(categories)],
    dates,
    order: typeof v.displayOrder === 'number' && Number.isFinite(v.displayOrder) ? v.displayOrder : 1000,
    featured: v.featured === true,
    draft: false,
    provisional: false,
    image: approvedImage(v.image),
    social: approvedImage(v.social),
    clips,
    videos,
    sources,
    timeline,
    relatedSlugs: list(v.relatedStorySlugs)
      .filter((slug): slug is string => typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
      .slice(0, 50),
    ...(doctor ? { doctorSlug: doctor.slug } : {}),
  };
}
export const orderMedia = (stories: MediaStory[]) =>
  [...stories].sort(
    (a, b) =>
      a.order - b.order ||
      (b.dates.find((d) => ['publication', 'coverage'].includes(d.type))?.date || '').localeCompare(
        a.dates.find((d) => ['publication', 'coverage'].includes(d.type))?.date || '',
      ) ||
      a.slug.localeCompare(b.slug),
  );
export function filterMedia(stories: MediaStory[], category: string, query: string, lang: 'en' | 'hi') {
  const q = query.trim().toLocaleLowerCase(lang === 'hi' ? 'hi-IN' : 'en-IN');
  return stories.filter(
    (s) =>
      (category === 'All' || s.categories.includes(category as MediaCategory)) &&
      (!q ||
        [s.title[lang], s.summary[lang], s.publisher[lang]]
          .join(' ')
          .toLocaleLowerCase(lang === 'hi' ? 'hi-IN' : 'en-IN')
          .includes(q)),
  );
}
export function shareUrl(origin: string, slug: string, lang: 'en' | 'hi', draft: boolean) {
  const base = publicSourceUrl(origin);
  return !draft && base && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    ? new URL(`/${lang}/media-community/${slug}`, base).href
    : null;
}
