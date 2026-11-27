// Served as a plain route (not the app/manifest.ts file convention) because that convention
// auto-links the manifest from EVERY page. Only the PWA layouts reference it (see lib/pwa.ts).
const manifest = {
  id: '/',
  name: 'RM Hospital Portal',
  short_name: 'RM HMS',
  description: 'Rajneesh Memorial Hospital Management Portal',
  lang: 'en-IN',
  start_url: '/login',
  scope: '/',
  display: 'standalone',
  background_color: '#FFFFFF',
  theme_color: '#0A3054',
  icons: [
    { src: '/branding/pwa/icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/branding/pwa/icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/branding/pwa/maskable-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/branding/pwa/maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
export function GET() {
  return Response.json(manifest, {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' },
  });
}
