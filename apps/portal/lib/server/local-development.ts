import 'server-only';
/** Not a production switch: recognised only on the isolated synthetic stack, during next dev. */
export function isolatedSyntheticDevelopment() {
  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.HMS_LOCAL_PREVIEW !== 'phase3b' ||
    process.env.HMS_ORGANIZATION_SLUG !== 'rm-local-synthetic'
  )
    return false;
  try {
    const u = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '');
    return u.hostname === '127.0.0.1' && u.port === '56321';
  } catch {
    return false;
  }
}
