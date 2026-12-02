import type { Metadata } from 'next';
import { LivePage } from '../../components/live';
import { PolicyPage } from '../../components/policy-page';
import {
  publicContent,
  publicCatalog,
  publicPolicies,
  canIndex,
  hospitalName,
  demoPublic,
} from '../../lib/live';
import { notFound, redirect } from 'next/navigation';
import { permanentRedirect } from 'next/navigation';
import { healthCard } from '../../lib/health-presentation';
import { policyDrafts, type PolicyKind } from '@hms/types';
export const dynamic = 'force-dynamic';
const labels: Record<string, string> = {
  about: 'About RM Hospital',
  contact: 'Contact and directions',
  facilities: 'Hospital facilities',
  doctors: 'Find a doctor',
  services: 'Departments and specialties',
  departments: 'Departments and specialties',
  'health-library': 'Health library',
  blog: 'Health blog',
  faq: 'Frequently asked questions',
  'patient-information': 'Patient information',
  'booking-guide': 'Booking guide',
  announcements: 'Announcements',
};
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<{ lang?: string }>;
}): Promise<Metadata> {
  const parts = (await params).slug,
    lang = (await searchParams).lang === 'hi' ? 'hi' : 'en';
  const [entries, catalog, policies, index] = await Promise.all([
    publicContent(),
    publicCatalog(),
    publicPolicies(),
    canIndex(),
  ]);
  const entry = entries.find((c) => c.slug === (parts[1] || parts[0]));
  if (['health-library', 'blog'].includes(parts[0])) {
    const article = parts.length === 2 && entry?.kind === 'article' ? entry : undefined;
    const card = article ? await healthCard(article, entries) : undefined;
    const contentLanguage = lang === 'hi' && article?.bodyHi ? 'hi' : 'en';
    const path = article ? `/health-library/${article.slug}` : `/${parts[0]}`;
    const title =
      (contentLanguage === 'hi' ? article?.website?.seoTitleHi || article?.titleHi : article?.seoTitle || article?.title) ||
      (parts[0] === 'blog'
        ? 'Health blog: seasonal and everyday care'
        : 'Health library: symptoms, prevention and care');
    const description =
      (contentLanguage === 'hi' ? article?.website?.seoDescriptionHi || article?.summaryHi : article?.seoDescription || article?.summary) ||
      'Explore clear, sourced guides to seasonal illness, common symptoms, prevention and everyday health for families in Sasaram, Rohtas and beyond.';
    const image =
      card?.image || (demoPublic && parts.length === 1 ? '/images/health/respiratory.png' : undefined);
    return {
      title: { absolute: `${title} | RM Hospital` },
      description,
      robots: { index, follow: index },
      alternates: {
        canonical: `/${contentLanguage}${path}`,
        languages: {
          en: `/en${path}`,
          ...(article?.bodyHi ? { hi: `/hi${path}` } : {}),
          'x-default': `/en${path}`,
        },
      },
      openGraph: {
        title: (contentLanguage === 'hi' ? article?.website?.ogTitleHi : article?.website?.ogTitle) || title,
        description: (contentLanguage === 'hi' ? article?.website?.ogDescriptionHi : article?.website?.ogDescription) || description,
        type: article ? 'article' : 'website',
        url: `/${contentLanguage}${path}`,
        locale: contentLanguage === 'hi' ? 'hi_IN' : 'en_IN',
        siteName: hospitalName,
        ...(image
          ? {
              images: [
                {
                  url: image,
                  width: 1536,
                  height: 1024,
                  alt: card?.imageAlt || 'Illustrative seasonal health and wellbeing photograph',
                },
              ],
            }
          : {}),
        ...(article?.publishedAt ? { publishedTime: article.publishedAt } : {}),
        ...(article?.editorial?.updated || article?.updatedAt
          ? { modifiedTime: article?.editorial?.updated || article?.updatedAt }
          : {}),
      },
      twitter: { card: 'summary_large_image', title, description, ...(image ? { images: [image] } : {}) },
    };
  }
  const doctor = parts[0] === 'doctors' ? catalog?.doctors.find((d) => d.slug === parts[1]) : null;
  const policy =
    parts[0] === 'policies'
      ? policies.find((p) => p.kind === parts[1]) ||
        (demoPublic ? policyDrafts[parts[1] as PolicyKind] : undefined)
      : null;
  const title =
    (lang === 'hi' ? doctor?.nameHi || doctor?.name : doctor?.name) ||
    (policy ? (lang === 'hi' ? policy.titleHi : policy.title) : null) ||
    (lang === 'hi' ? entry?.website?.seoTitleHi || entry?.titleHi : entry?.seoTitle) ||
    entry?.title ||
    labels[parts[0]] ||
    'Page not found';
  const path = '/' + parts.join('/');
  return {
    title,
    description: (lang === 'hi' ? entry?.website?.seoDescriptionHi || entry?.summaryHi : entry?.seoDescription || entry?.summary) || doctor?.specialty || `${title} — ${hospitalName}`,
    robots: { index, follow: index },
    alternates: {
      canonical: `/${lang}${path}`,
      languages: { en: `/en${path}`, hi: `/hi${path}`, 'x-default': `/en${path}` },
    },
    openGraph: { title: (lang === 'hi' ? entry?.website?.ogTitleHi : entry?.website?.ogTitle) || title,
      description: (lang === 'hi' ? entry?.website?.ogDescriptionHi : entry?.website?.ogDescription) || undefined,
      images: entry?.mediaPath ? [{url:entry.mediaPath,alt:entry.mediaAlt || ''}] : undefined,
      locale: lang === 'hi' ? 'hi_IN' : 'en_IN' },
  };
}
export default async function PublicPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<{ lang?: string; version?: string; season?: string }>;
}) {
  const parts = (await params).slug,
    q = await searchParams;
  if (parts[0] === 'blog' && parts.length === 2)
    permanentRedirect(`/${q.lang === 'hi' ? 'hi' : 'en'}/health-library/${encodeURIComponent(parts[1])}`);
  if (parts[0] === 'policies') {
    if (parts[1] === 'booking') redirect('/policies/terms');
    if (parts.length !== 2 || !['privacy', 'terms', 'refund'].includes(parts[1])) notFound();
    return <PolicyPage kind={parts[1] as PolicyKind} version={q.version} />;
  }
  return <LivePage parts={parts} language={q.lang === 'hi' ? 'hi' : 'en'} season={q.season} />;
}
