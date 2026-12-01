// Single source of truth for RM Hospital branding. Apps import this instead of hardcoding names, colours or logo paths.
// Contact details are intentionally NOT defaulted: they come from env/settings and are omitted until supplied.
// NEXT_PUBLIC_* values must be referenced as literal `process.env.NEXT_PUBLIC_X` so Next.js can inline them.
const text = (value: string | undefined, fallback = '') => (value && value.trim()) || fallback;
// Keep deployed filenames and pathnames stable while bypassing older browser/CDN asset entries.
export const brandingAsset = (path: string) => `${path}?v=rajnish-20261201`;

export const brand = {
  officialName: text(process.env.NEXT_PUBLIC_HOSPITAL_OFFICIAL_NAME, 'RAJNISH MEMORIAL HOSPITAL'),
  shortName: text(process.env.NEXT_PUBLIC_HOSPITAL_SHORT_NAME, 'RM Hospital'),
  portalName: 'RM Hospital Portal',
  portalShortName: 'RM HMS',
  tagline: 'A Legacy of Care',
  // PROVISIONAL spelling (supplied asset package). Keep configurable until the official registered spelling is confirmed.
  hindiName: text(process.env.NEXT_PUBLIC_HOSPITAL_NAME_HI, 'रजनीश मेमोरियल हॉस्पिटल'),
  colors: {
    navy: '#0A3054',
    teal: '#028E91',
    // Darker teal for text-bearing UI (white-on-teal buttons, links). #028E91 on white is only ~3.9:1; this is ~5.6:1.
    tealStrong: '#017478',
    mint: '#D9F0F0',
    background: '#F2F8FA',
    slate: '#33485A',
    white: '#FFFFFF',
  },
  languages: ['en-IN', 'hi-IN'] as const,
  // Served from each app's own public/branding/logos (the website and portal deploy separately).
  logos: {
    base: '/branding/logos',
    horizontal: brandingAsset('/branding/logos/rm-primary-horizontal.svg'),
    horizontalCompact: brandingAsset('/branding/logos/rm-horizontal-no-tagline.svg'),
    horizontalWhite: brandingAsset('/branding/logos/rm-horizontal-white.svg'),
    stacked: brandingAsset('/branding/logos/rm-original-layout.svg'),
    stackedWhite: brandingAsset('/branding/logos/rm-reverse-white.svg'),
    bilingual: brandingAsset('/branding/logos/rm-bilingual.svg'),
    symbol: brandingAsset('/branding/logos/rm-symbol.svg'),
    symbolWhite: brandingAsset('/branding/logos/rm-symbol-white.svg'),
  },
  favicons: {
    svg: brandingAsset('/branding/favicons/favicon.svg'),
    ico: brandingAsset('/branding/favicons/favicon.ico'),
    png16: brandingAsset('/branding/favicons/favicon-16x16.png'),
    png32: brandingAsset('/branding/favicons/favicon-32x32.png'),
    png48: brandingAsset('/branding/favicons/favicon-48x48.png'),
  },
  social: {
    openGraph: brandingAsset('/branding/social/open-graph-1200x630.png'),
    openGraphSize: [1200, 630] as const,
  },
} as const;

// Shape matches Next.js `metadata.icons.icon`; shared so the website and portal advertise identical favicons.
export const faviconLinks = [
  { url: brand.favicons.svg, type: 'image/svg+xml' },
  { url: brand.favicons.ico, sizes: 'any' },
  { url: brand.favicons.png16, sizes: '16x16', type: 'image/png' },
  { url: brand.favicons.png32, sizes: '32x32', type: 'image/png' },
  { url: brand.favicons.png48, sizes: '48x48', type: 'image/png' },
];
