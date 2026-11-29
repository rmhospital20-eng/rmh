export const dynamic = 'force-dynamic';
import type { MetadataRoute } from 'next';
import { canIndex } from '../lib/live';
import { siteUrl } from '../lib/config';
export default async function robots(): Promise<MetadataRoute.Robots> {
  return (await canIndex())
    ? {
        rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/demo/'] },
        sitemap: new URL('/sitemap.xml', siteUrl).href,
      }
    : { rules: { userAgent: '*', disallow: '/' } };
}
