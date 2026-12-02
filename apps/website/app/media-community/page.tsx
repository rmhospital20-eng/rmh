import type { Metadata } from 'next';
import { publicMedia } from '../../lib/media';
import { canIndex } from '../../lib/live';
import { PageHero } from '../../components/page-hero';
import { MediaArchive } from '../../components/media-community';
export const dynamic = 'force-dynamic';
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}): Promise<Metadata> {
  const lang = (await searchParams).lang === 'hi' ? 'hi' : 'en';
  const title = lang === 'hi' ? 'मीडिया और समुदाय' : 'Media & Community';
  const index = await canIndex();
  return {
    title,
    description:
      lang === 'hi'
        ? 'मीडिया कवरेज और सामुदायिक स्वास्थ्य पहल।'
        : 'Media coverage and community healthcare initiatives.',
    robots: { index, follow: index },
    alternates: {
      canonical: `/${lang}/media-community`,
      languages: { en: '/en/media-community', hi: '/hi/media-community', 'x-default': '/en/media-community' },
    },
  };
}
export default async function Archive({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const hi = (await searchParams).lang === 'hi';
  return (
    <>
      <PageHero
        title={hi ? 'मीडिया और समुदाय' : 'Media & Community'}
        description={
          hi
            ? 'समाचार, स्वास्थ्य जागरूकता और सामुदायिक स्वास्थ्य पहल के स्रोत।'
            : 'Sources of news, health awareness and care within the community.'
        }
        parts={['media-community']}
      />
      <MediaArchive stories={await publicMedia()} />
    </>
  );
}
