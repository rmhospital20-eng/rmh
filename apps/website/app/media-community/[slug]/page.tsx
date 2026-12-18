import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { publicMedia } from '../../../lib/media';
import { canIndex, publicMediaEntries } from '../../../lib/live';
import { siteUrl } from '../../../lib/config';
import { MediaStoryPage } from '../../../components/media-community';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string }> };
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const slug = (await params).slug,
    lang = (await searchParams).lang === 'hi' ? 'hi' : 'en';
  const story = (await publicMedia()).find((s) => s.slug === slug && !s.draft);
  if (!story)
    return {
      title: lang === 'hi' ? 'मीडिया समीक्षा' : 'Media review',
      robots: { index: false, follow: false },
      openGraph: { title: 'Media & Community', images: [] },
      twitter: { card: 'summary', images: [] },
    };
  const entry = (await publicMediaEntries()).find((e) => e.slug === slug);
  const path = `/media-community/${slug}`,
    title = (lang === 'hi' ? entry?.website?.seoTitleHi : entry?.seoTitle) || story.title[lang],
    description =
      (lang === 'hi' ? entry?.website?.seoDescriptionHi : entry?.seoDescription) || story.summary[lang],
    index = await canIndex();
  return {
    title,
    description,
    robots: { index, follow: index },
    alternates: {
      canonical: `/${lang}${path}`,
      languages: { en: `/en${path}`, hi: `/hi${path}`, 'x-default': `/en${path}` },
    },
    openGraph: {
      title: (lang === 'hi' ? entry?.website?.ogTitleHi : entry?.website?.ogTitle) || title,
      description:
        (lang === 'hi' ? entry?.website?.ogDescriptionHi : entry?.website?.ogDescription) || description,
      type: 'article',
      url: `/${lang}${path}`,
      locale: lang === 'hi' ? 'hi_IN' : 'en_IN',
      images: story.social
        ? [
            {
              url: story.social.src,
              width: story.social.width,
              height: story.social.height,
              alt: story.social.alt[lang],
            },
          ]
        : [],
    },
    twitter: {
      card: story.social ? 'summary_large_image' : 'summary',
      title,
      description,
      images: story.social ? [story.social.src] : [],
    },
  };
}
export default async function Story({ params }: Props) {
  const slug = (await params).slug,
    stories = await publicMedia(),
    story = stories.find((s) => s.slug === slug);
  if (!story) notFound();
  const shareOrigin =
    process.env.NODE_ENV === 'production' &&
    !['preview', 'development'].includes(process.env.VERCEL_ENV || '') &&
    !['deploy-preview', 'branch-deploy'].includes(process.env.CONTEXT || '')
      ? siteUrl
      : '';
  return (
    <MediaStoryPage
      story={story}
      related={stories
        .filter(
          (s) => s.slug !== slug && (!story.relatedSlugs?.length || story.relatedSlugs.includes(s.slug)),
        )
        .slice(0, 3)}
      origin={shareOrigin}
    />
  );
}
