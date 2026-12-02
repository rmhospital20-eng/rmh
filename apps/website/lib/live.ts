import 'server-only';
import { cache } from 'react';
import { brand, hospitalDisplayText } from '@hms/ui';
import { policyDrafts, type PolicyDocument } from '@hms/types';
import { resolveContentMode, publishablePhone } from './content-mode';
import { publishedCatalog } from './published-catalog';
import type { HealthEditorial } from './health-articles';
export const contentMode = resolveContentMode(process.env);
export const demoPublic = contentMode === 'development';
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
  mediaAssetId?: string;
  website?: { featured?: boolean; displayOrder?: number; visible?: boolean; seoTitleHi?: string; seoDescriptionHi?: string; ogTitle?: string; ogTitleHi?: string; ogDescription?: string; ogDescriptionHi?: string };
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
  nameHi?: string;
  role?: string;
  roleHi?: string;
  bioHi?: string;
  principal?: boolean;
  bookingAvailable?: boolean;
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
  appointmentPhone?: string;
  facebookUrl?: string;
  youtubeUrl?: string;
  instagramUrl?: string;
  shortName?: string;
  hindiName?: string;
  principalDoctorId?: string;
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
const stagingUnblocked =
  process.env.NODE_ENV !== 'production' ||
  process.env.HMS_STAGING_DEMO === 'true' ||
  process.env.VERCEL_ENV === 'preview' ||
  process.env.VERCEL_GIT_COMMIT_REF === 'staging';
export const publicCatalog = cache(async (): Promise<Catalog | null> => {
  if (demoPublic) return (await import('./showcase')).showcaseCatalog;
  if (!(await publicSettings()).launchReady) return null;
  const catalog = await publicRPC<Catalog>('hms_catalog', scope());
  // The RPC already requires active, published, verified branch doctors. Never
  // synthesize a fallback catalog or operational ID when it is unavailable.
  const published = publishedCatalog(catalog);
  if (!published) return null;
  const translations = await publicContent();
  return {
    ...published,
    doctors: published.doctors.map((doctor) => {
      const translation = translations.find(
        (entry) => entry.kind === 'page' && entry.slug === `doctor-${doctor.slug}`,
      );
      return {
        ...doctor,
        bio: translation?.body || doctor.bio,
        nameHi: translation?.titleHi || undefined,
        bioHi: translation?.bodyHi || undefined,
      };
    }),
  };
});
const publishedContent = cache(async () => {
  if (!(await publicSettings()).launchReady) return [];
  return (await publicRPC<PublicEntry[]>('hms_public_content', org())) || [];
});
export const publicContent = cache(async () => {
  if (demoPublic) return (await import('./showcase')).showcaseContent;
  return (await publishedContent()).filter((e) => e.category !== 'media-community');
});
export const publicMediaEntries = cache(async () =>
  demoPublic ? [] : (await publishedContent()).filter((e) => e.category === 'media-community'),
);
export const publicSettings = cache(async (): Promise<HospitalPublicSettings> => {
  if (demoPublic) return (await import('./showcase')).showcaseSettings;
  const settings = await publicRPC<HospitalPublicSettings>('hms_public_settings', scope());
  if (!settings?.launchReady) {
    if (!stagingUnblocked) return {};
    return {
      ...(settings || {}),
      name: hospitalDisplayText(settings?.name || brand.officialName),
      description: settings?.description || hospitalDescription,
      timezone: settings?.timezone || 'Asia/Kolkata',
      launchReady: true,
    };
  }
  return {
    ...settings,
    name: hospitalDisplayText(settings.name || brand.officialName),
    phone: publishablePhone(settings.phone) ? settings.phone : undefined,
    appointmentPhone: publishablePhone(settings.appointmentPhone) ? settings.appointmentPhone : undefined,
    whatsapp: publishablePhone(settings.whatsapp) ? settings.whatsapp : undefined,
    email: settings.email && !/\.example(?:$|[/\s])/i.test(settings.email) ? settings.email : undefined,
  };
});
export const publicPolicies = cache(async () => {
  const rows = (await publicRPC<PolicyDocument[]>('hms_public_policies', org())) || [];
  if (rows.length > 0 || !stagingUnblocked) return rows;
  return Object.values(policyDrafts);
});
export async function canIndex() {
  return !demoPublic && process.env.HMS_ALLOW_INDEXING === 'true' && !!(await publicSettings()).launchReady;
}
export const contentPath = (c: PublicEntry) =>
  c.category === 'media-community'
    ? `/media-community/${c.slug}`
    : c.kind === 'page'
      ? `/${c.slug}`
      : c.kind === 'service'
        ? `/services/${c.slug}`
        : c.kind === 'article'
          ? `/health-library/${c.slug}`
          : c.kind === 'faq'
            ? `/faq/${c.slug}`
            : `/announcements/${c.slug}`;
