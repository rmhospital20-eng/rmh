import type { WebsiteDocument } from '@hms/types/website';

export function youtubeId(value: string): string | null {
  if (/^[A-Za-z0-9_-]{11}$/.test(value.trim())) return value.trim();
  try {
    const u = new URL(/^https:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    let id = '';
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(host)) {
      if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
      else if (/^\/(shorts|embed|live)\/[A-Za-z0-9_-]{11}\/?$/.test(u.pathname))
        id = u.pathname.split('/')[2];
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
export const websiteUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function websiteImageSlots(d: WebsiteDocument): string[] {
  if (d.kind === 'faq' || d.slug === 'principal-doctor' || d.media) return [];
  if (d.kind === 'article') return [`article-${d.slug}`];
  if (d.kind === 'service') return [`service-${d.slug}`];
  if (d.kind === 'landing') return [`announcement-${d.slug}`];
  if (d.slug === 'home-hero') return ['home-hero'];
  if (d.slug.startsWith('doctor-')) return [d.slug];
  if (d.slug === 'about') return ['about-hero'];
  if (d.slug === 'facilities') return ['facilities-content', 'facilities-hero', 'home-facilities'];
  if (d.slug === 'patient-information') return ['patient-information-content', 'patient-information-hero'];
  return [`${d.slug}-content`];
}
export function safePublicUrl(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !/^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[|169\.254\.)/i.test(u.hostname) &&
      !/\.(example|invalid|test|local)$/i.test(u.hostname) &&
      !['example.com', 'example.org', 'example.net'].includes(u.hostname)
    );
  } catch {
    return false;
  }
}
export function websiteIssues(d: WebsiteDocument, publish = false): string[] {
  const errors: string[] = [];
  if (!['page', 'service', 'article', 'faq', 'landing'].includes(d.kind))
    errors.push('Choose a supported content type.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.slug) || d.slug.length > 80)
    errors.push('Use a unique lowercase URL slug.');
  if (d.title.trim().length < 2 || d.title.length > 160)
    errors.push('Enter an English title (2–160 characters).');
  if (d.summary.length > 400 || d.summaryHi.length > 400)
    errors.push('Keep summaries within 400 characters.');
  if (!d.body.trim() || d.body.length > 20000 || d.bodyHi.length > 20000)
    errors.push('Enter the content, within 20,000 characters per language.');
  if (publish && !d.titleHi.trim()) errors.push('Add the Hindi title before publication.');
  if (publish && d.kind !== 'article' && !d.bodyHi.trim())
    errors.push('Complete both language bodies before publication.');
  const raw = JSON.stringify(d);
  if (
    /<\/?[a-z][^>]*>|javascript:|data:text\/|vbscript:|SRC-[A-Z0-9]|RM-PR-\d|docs[\\/]website-content|(?:^|[\s"\x27(])[A-Z]:[\\/]|\\Users\\|[a-f0-9]{64}/i.test(
      raw,
    )
  )
    errors.push('Remove HTML, scripts, private evidence paths, hashes and internal references.');
  for (const key of ['seoTitle', 'seoTitleHi', 'ogTitle', 'ogTitleHi'] as const)
    if (d[key].length > 100) errors.push(`${key}: keep within 100 characters.`);
  for (const key of ['seoDescription', 'seoDescriptionHi', 'ogDescription', 'ogDescriptionHi'] as const)
    if (d[key].length > 200) errors.push(`${key}: keep within 200 characters.`);
  for (const key of ['assetId', 'departmentId', 'doctorId'] as const)
    if (d[key] && !websiteUuid(d[key])) errors.push(`${key}: choose an existing record.`);
  if (d.assetId && !websiteImageSlots(d).includes(d.mediaSlot))
    errors.push('Choose a supported image placement for this page.');
  if (d.startsAt && Number.isNaN(Date.parse(d.startsAt)))
    errors.push('Enter a valid publication start date.');
  if (
    d.expiresAt &&
    (Number.isNaN(Date.parse(d.expiresAt)) ||
      (d.startsAt && Date.parse(d.expiresAt) <= Date.parse(d.startsAt)))
  )
    errors.push('Expiry must follow the start date.');
  if (d.media) {
    const m = d.media;
    if (d.kind !== 'landing' || d.category !== 'media-community')
      errors.push('Media stories use the existing landing content type and media-community category.');
    if (
      publish &&
      (!m.publisher.en.trim() ||
        !m.publisher.hi.trim() ||
        !d.summary.trim() ||
        !d.summaryHi.trim() ||
        !d.bodyHi.trim())
    )
      errors.push('Complete media titles, summaries, editorial and publisher in both languages.');
    if (m.videos.some((v) => !youtubeId(v.id)))
      errors.push('Use a valid 11-character YouTube ID or supported YouTube URL.');
    if (m.sources.some((s) => !safePublicUrl(s.url)))
      errors.push('Source links must be valid public HTTPS URLs.');
    if (publish && !m.categories.length) errors.push('Select a media category.');
    if (
      [
        m.imageAssetId,
        m.socialAssetId,
        m.associatedDoctorId,
        ...(m.relatedIds || []),
        ...m.clips.map((c) => c.assetId),
      ].some((id) => id && !websiteUuid(id))
    )
      errors.push('Choose existing assets, doctors and related stories.');
    if (
      m.dates.some(
        (v) =>
          v.date &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) ||
            Number.isNaN(Date.parse(v.date)) ||
            new Date(v.date).toISOString().slice(0, 10) !== v.date),
      )
    )
      errors.push('Check the actual source dates.');
  }
  return [...new Set(errors)];
}
