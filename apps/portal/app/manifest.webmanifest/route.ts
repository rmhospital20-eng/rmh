// Served as a plain route (not the app/manifest.ts file convention) because that convention
// auto-links the manifest from EVERY page. Only the PWA layouts reference it (see lib/pwa.ts).
import { brand, brandingAsset } from '@hms/ui';

const manifest = {
  id: '/',
  name: brand.portalName,
  short_name: brand.portalShortName,
  description: `${brand.officialName} Management Portal`,
  lang: 'en-IN',
  start_url: '/login',
  scope: '/',
  display: 'standalone',
  background_color: '#FFFFFF',
  theme_color: '#0A3054',
  icons: [
    {
      src: brandingAsset('/branding/pwa/icon-192x192.png'),
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: brandingAsset('/branding/pwa/icon-512x512.png'),
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: brandingAsset('/branding/pwa/maskable-192x192.png'),
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: brandingAsset('/branding/pwa/maskable-512x512.png'),
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};
export function GET() {
  return Response.json(manifest, {
    headers: {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'no-cache, max-age=0, must-revalidate',
      'CDN-Cache-Control': 'no-store',
      'Vercel-CDN-Cache-Control': 'no-store',
    },
  });
}
