export const dynamic = 'force-dynamic';
import type { MetadataRoute } from 'next';
import { canIndex, publicContent, publicCatalog, contentPath } from '../lib/live';
import { siteUrl } from '../lib/config';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!(await canIndex())) return [];
  const [entries, catalog] = await Promise.all([publicContent(), publicCatalog()]);
  const paths = [
    ...new Set([
      '/',
      '/about',
      '/contact',
      '/doctors',
      '/services',
      '/facilities',
      '/health-library',
      '/blog',
      '/patient-information',
      '/booking-guide',
      '/faq',
      '/announcements',
      '/policies/privacy',
      '/policies/terms',
      '/policies/refund',
      ...entries.filter((e) => !e.slug.startsWith('home-') && !e.slug.startsWith('media-')).map(contentPath),
      ...(catalog?.doctors.map((d) => `/doctors/${d.slug}`) || []),
    ]),
  ];
  return paths.flatMap((path) =>
    ['en', 'hi'].map((lang) => ({
      url: new URL(`/${lang}${path === '/' ? '' : path}`, siteUrl).href,
      alternates: {
        languages: {
          en: new URL(`/en${path === '/' ? '' : path}`, siteUrl).href,
          hi: new URL(`/hi${path === '/' ? '' : path}`, siteUrl).href,
        },
      },
    })),
  );
}
