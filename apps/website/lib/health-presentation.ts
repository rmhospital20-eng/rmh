import 'server-only';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { demoPublic, type PublicEntry } from './live';
import type { HealthSection } from './health-articles';

export type HealthCardData = {
  slug: string;
  title: string;
  titleHi?: string;
  summary: string;
  summaryHi?: string;
  category: string;
  season: string;
  tags: string[];
  image?: string;
  imageAlt: string;
  imageAltHi?: string;
  minutes: number;
  updated?: string;
  pending: boolean;
};
export async function healthCard(entry: PublicEntry, allEntries: PublicEntry[]): Promise<HealthCardData> {
  const editorial = demoPublic ? entry.editorial : undefined;
  const media = allEntries.find((e) => e.mediaSlot === `article-${entry.slug}` && e.mediaPath && e.mediaAlt);
  const illustration = demoPublic
    ? (await import('./showcase')).showcaseMedia[`article-${entry.slug}`]
    : undefined;
  let image = editorial?.image || media?.mediaPath || illustration?.src;
  const imageAlt = editorial?.imageAlt || media?.mediaAlt || illustration?.alt || '';
  if (image) {
    const root = path.resolve(process.cwd(), 'public'),
      file = path.resolve(root, '.' + image);
    if (!image.startsWith('/') || !file.startsWith(root + path.sep)) image = undefined;
    else {
      try {
        if (!(media?.mediaAssetId && image === `/media/approved/${media.mediaAssetId}.webp`)) await access(file);
      } catch {
        image = undefined;
      }
    }
  }
  const words = entry.body.trim().split(/\s+/).length;
  return {
    slug: entry.slug,
    title: entry.title,
    titleHi: entry.titleHi,
    summary: entry.summary || '',
    summaryHi: entry.summaryHi,
    category: entry.category || 'Patient information',
    season: editorial?.season || 'Year-round',
    tags: editorial?.tags || [],
    image,
    imageAlt,
    imageAltHi: editorial?.imageAltHi,
    minutes: Math.max(2, Math.ceil(words / 200)),
    updated: editorial?.updated || entry.lastReviewed || entry.publishedAt,
    pending: !!editorial || !entry.reviewer || !entry.lastReviewed,
  };
}
export function bodySections(body: string): HealthSection[] {
  const sections: HealthSection[] = [];
  for (const block of body
    .split(/\n\s*\n/)
    .map((v) => v.trim())
    .filter(Boolean)) {
    if (block.startsWith('## '))
      sections.push({ id: `section-${sections.length + 1}`, title: block.slice(3), paragraphs: [] });
    else {
      if (!sections.length) sections.push({ id: 'overview', title: 'Overview', paragraphs: [] });
      sections[sections.length - 1].paragraphs.push(block);
    }
  }
  return sections;
}
export function healthDate(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}
