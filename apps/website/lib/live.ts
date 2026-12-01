import 'server-only';
import { cache } from 'react';
import { brand } from '@hms/ui';
import { type PolicyDocument } from '@hms/types';
import { showcaseCatalog, showcaseContent, showcaseSettings } from './showcase';
import type { HealthEditorial } from './health-articles';
const localBackendConfigured = (() => {
  try {
    return (
      ['localhost', '127.0.0.1', '[::1]'].includes(
        new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').hostname,
      ) &&
      !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
      !!process.env.HMS_ORGANIZATION_SLUG &&
      !!process.env.HMS_BRANCH_CODE
    );
  } catch {
    return false;
  }
})();
export const demoPublic =
  process.env.HMS_PUBLIC_SHOWCASE === 'true' ||
  (process.env.NODE_ENV !== 'production' &&
    (process.env.HMS_DEMO_MODE === 'true' ||
      (!localBackendConfigured && process.env.HMS_PUBLIC_SHOWCASE !== 'false')));
export const publicLive = !demoPublic;
export const hospitalName = brand.officialName;
export const hospitalDescription =
  'Find your doctor, plan an outpatient visit and stay connected to your care.';
// Legacy exports remain for existing components. Approved public settings are the sole contact source.
export const hospitalAddress = '',
  hospitalPhone = '',
  hospitalEmail = '',
  hospitalHours = '';
export const indexLive = false;
export type PublicEntry = {
  editorial?: HealthEditorial;
  mediaSlot?: string;
  mediaPath?: string;
  mediaAlt?: string;
  kind: string;
  slug: string;
  title: string;
  summary: string | null;
  body: string;
  titleHi?: string;
  summaryHi?: string;
  bodyHi?: string;
  category?: string;
  author?: string;
  reviewer?: string;
  lastReviewed?: string;
  publishedAt?: string;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
};
export type PublicDoctor = {
  portraitSrc?: string;
  preview?: boolean;
  id: string;
  slug: string;
  name: string;
  specialty: string;
  departmentId?: string;
  feePaise: number;
  bio?: string | null;
  registrationNumber?: string | null;
  qualifications?: string;
  languages?: string;
  interests?: string;
  experience?: string;
  schedule?: { weekday: number; start: string; end: string }[];
};
export type Catalog = {
  branchId: string;
  timezone?: string;
  bookingEnabled: boolean;
  onlineEnabled: boolean;
  doctors: PublicDoctor[];
};
export type HospitalPublicSettings = {
  mapQuery?: string;
  preview?: boolean;
  name?: string;
  legalOperator?: string;
  address?: string;
  phone?: string;
  email?: string;
  hours?: string;
  whatsapp?: string;
  description?: string;
  privacyEmail?: string;
  grievanceContact?: string;
  processorSummary?: string;
  retentionSummary?: string;
  arrivalInstructions?: string;
  searchVerification?: string;
  timezone?: string;
  launchReady?: boolean;
};
export async function publicRPC<T>(name: string, params: Record<string, string>): Promise<T | null> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key || !process.env.HMS_ORGANIZATION_SLUG) return null;
  if (
    process.env.NODE_ENV !== 'production' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)
  )
    return null;
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: key,
        'Content-Type': 'application/json',
        ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(params),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
const org = () => ({ p_slug: process.env.HMS_ORGANIZATION_SLUG || '' });
const scope = () => ({ ...org(), p_branch: process.env.HMS_BRANCH_CODE || '' });
export const publicCatalog = cache(async (): Promise<Catalog | null> =>
  demoPublic ? showcaseCatalog : publicRPC<Catalog>('hms_catalog', scope()),
);
export const publicContent = cache(async () =>
  demoPublic ? showcaseContent : (await publicRPC<PublicEntry[]>('hms_public_content', org())) || [],
);
export const publicSettings = cache(async () =>
  demoPublic
    ? showcaseSettings
    : (await publicRPC<HospitalPublicSettings>('hms_public_settings', scope())) || {},
);
export const publicPolicies = cache(
  async () => (await publicRPC<PolicyDocument[]>('hms_public_policies', org())) || [],
);
export async function canIndex() {
  return !demoPublic && process.env.HMS_ALLOW_INDEXING === 'true' && !!(await publicSettings()).launchReady;
}
export const contentPath = (c: PublicEntry) =>
  c.kind === 'page'
    ? `/${c.slug}`
    : c.kind === 'service'
      ? `/services/${c.slug}`
      : c.kind === 'article'
        ? `/health-library/${c.slug}`
        : c.kind === 'faq'
          ? `/faq/${c.slug}`
          : `/announcements/${c.slug}`;
