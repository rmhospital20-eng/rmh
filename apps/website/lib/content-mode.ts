export function publishablePhone(value: string | undefined): boolean {
  const normalized = value?.replace(/[\s()-]/g, '');
  return !!normalized && /^\+?[1-9]\d{9,14}$/.test(normalized) && !/0{8}/.test(normalized);
}

/** Pure server configuration policy. Browser inputs never participate. */
export function resolveContentMode(env: Record<string, string | undefined>): 'development' | 'published' {
  const loopback = (value: string | undefined) => {
    try {
      const url = new URL(value || '');
      return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    } catch {
      return false;
    }
  };
  // Production builds (including hosted previews) can never opt in. A private review
  // deployment would need its existing authenticated controls; no env override exists.
  if (env.NODE_ENV !== 'development' || env.HMS_PUBLIC_SHOWCASE !== 'true') return 'published';
  if (
    [
      'VERCEL',
      'VERCEL_ENV',
      'VERCEL_TARGET_ENV',
      'CI',
      'GITHUB_ACTIONS',
      'RAILWAY_ENVIRONMENT_NAME',
      'NETLIFY',
      'CF_PAGES',
    ].some((key) => !!env[key])
  )
    return 'published';
  if (!loopback(env.NEXT_PUBLIC_WEBSITE_URL) || !loopback(env.NEXT_PUBLIC_PORTAL_URL)) return 'published';
  if (env.NEXT_PUBLIC_SUPABASE_URL && !loopback(env.NEXT_PUBLIC_SUPABASE_URL)) return 'published';
  return 'development';
}
