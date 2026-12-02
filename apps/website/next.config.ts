// Staging deployment trigger: no behavior change.
import type { NextConfig } from 'next';
const config: NextConfig = {
  distDir:
    process.env.HMS_LOCAL_PREVIEW === 'website-homepage-build'
      ? '.next-phase3b-homepage-build'
      : process.env.HMS_LOCAL_PREVIEW === 'website-media-build'
        ? '.next-phase3b-media-build'
        : process.env.HMS_LOCAL_PREVIEW === 'website-identity-dev'
          ? '.next-phase3b-identity-dev'
          : process.env.HMS_LOCAL_PREVIEW === 'website-identity-build'
            ? '.next-phase3b-identity-build'
            : process.env.HMS_LOCAL_PREVIEW === 'phase3b-build'
              ? '.next-phase3b-build'
              : process.env.HMS_LOCAL_PREVIEW === 'phase3b'
                ? '.next-phase3b'
                : '.next',
  transpilePackages: ['@hms/ui', '@hms/types', '@hms/validation'],
  // Local review evidence is never a production server deployment dependency.
  outputFileTracingExcludes: {
    '/*': ['../../docs/website-content/**/*', '../../review/website-phase*/**/*'],
  },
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
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value:
              "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; frame-src https://www.youtube-nocookie.com https://maps.google.com https://www.google.com/maps/embed",
          },
        ],
      },
    ];
  },
};
export default config;
