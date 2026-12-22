// Staging deployment trigger: no behavior change.
import type { NextConfig } from 'next';
const config: NextConfig = {
  distDir:
    process.env.HMS_LOCAL_PREVIEW === 'phase3b-build'
      ? '.next-phase3b-build'
      : process.env.HMS_LOCAL_PREVIEW === 'phase3b'
        ? '.next-phase3b'
        : '.next',
  transpilePackages: ['@hms/core', '@hms/ui', '@hms/types', '@hms/validation'],
  poweredByHeader: false,
  images: { formats: ['image/avif', 'image/webp'] },
  async headers() {
    return [
      {
        source: '/branding/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'CDN-Cache-Control', value: 'no-store' },
          { key: 'Vercel-CDN-Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
        ],
      },
      {
        // The in-app document viewer shows the private PDF in a frame of this same site. Declared after the rule above so it
        // replaces its framing headers for this one route only; every other page and response still refuses framing.
        source: '/api/v2/documents/file/:id',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
          },
        ],
      },
    ];
  },
};
export default config;
