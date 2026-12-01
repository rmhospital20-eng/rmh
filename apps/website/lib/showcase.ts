import { doctors, services, articles } from '@hms/types';
import { brand } from '@hms/ui';
import { healthDrafts, editorialBody, healthSeoTitles } from './health-articles';
import type { Catalog, HospitalPublicSettings, PublicEntry } from './live';

// EDIT THESE PLACEHOLDERS HERE. This source is used only by the local design preview.
// Approved operational content continues to come from the database.
export const showcaseSettings: HospitalPublicSettings = {
  name: brand.officialName,
  address: 'Hospital Road, near Railway Station, Sasaram, Rohtas, Bihar 821115',
  phone: '+91 00000 00000',
  email: 'care@rmhospital.example',
  hours: 'Monday–Saturday · 9:00 AM–7:00 PM',
  description:
    'Thoughtful care, clear answers and a simpler hospital visit. Find your doctor and take the next step with RM Hospital.',
  arrivalInstructions:
    'Please arrive 15 minutes before your appointment and bring any relevant previous records.',
  // Sasaram city centre only; replace with the hospital's verified map coordinates.
  mapQuery: '24.953415,84.011858',
  preview: true,
  launchReady: false,
  timezone: 'Asia/Kolkata',
};

const qualifications: Record<string, string> = {
  'ananya-sharma': 'MBBS, MD · General Medicine',
  'arjun-mehta': 'MBBS, MS · Orthopaedics',
  'meera-rao': 'MBBS, MD · Paediatrics',
};
const biographies: Record<string, string> = {
  'ananya-sharma':
    'A considered, patient-first approach to everyday health concerns, preventive care and ongoing wellbeing.',
  'arjun-mehta':
    'Helping patients understand bone and joint concerns, with a focus on movement, comfort and everyday activity.',
  'meera-rao':
    'A reassuring consultation experience for children and their families, from routine visits to questions about growing up.',
};
export const showcaseCatalog: Catalog = {
  branchId: 'local-showcase',
  bookingEnabled: false,
  onlineEnabled: false,
  timezone: 'Asia/Kolkata',
  doctors: doctors.map((d) => ({
    id: d.slug,
    slug: d.slug,
    name: d.name,
    specialty: d.specialty,
    feePaise: d.fee * 100,
    bio: biographies[d.slug],
    qualifications: qualifications[d.slug],
    languages: 'English, Hindi',
    portraitSrc: `/images/${d.slug}.webp`,
    preview: true,
    schedule: (d.slug === 'arjun-mehta'
      ? [1, 3, 5]
      : d.slug === 'meera-rao'
        ? [2, 4, 6]
        : [1, 2, 3, 4, 5, 6]
    ).map((weekday) => ({ weekday, start: '09:00', end: '17:00' })),
  })),
};

const entry = (kind: string, slug: string, title: string, summary: string, body: string): PublicEntry => ({
  kind,
  slug,
  title,
  summary,
  body,
  seoTitle: null,
  seoDescription: null,
  updatedAt: '',
});
export const showcaseContent: PublicEntry[] = [
  ...[...healthDrafts]
    .sort((a, b) => {
      const order = [
        'cold-flu-symptoms-home-care',
        'dengue-symptoms-warning-signs-prevention',
        'diarrhoea-ors-dehydration-care',
        'allergy-sneezing-runny-nose-care',
        'ringworm-fungal-skin-infection-care',
        'chikungunya-joint-pain-recovery',
        'children-cough-cold-fever-warning-signs',
        'high-blood-pressure-checks-daily-care',
        'heat-exhaustion-heatstroke-first-aid',
        'malaria-fever-testing-treatment',
        'diabetes-early-signs-testing-daily-care',
        'covid-19-symptoms-care-prevention',
        'fever-in-adults-when-to-see-doctor',
      ];
      const rank = (slug: string) => {
        const index = order.indexOf(slug);
        return index < 0 ? order.length : index;
      };
      return rank(a.slug) - rank(b.slug);
    })
    .map((a) => ({
      ...entry('article', a.slug, a.title, a.summary, editorialBody(a.editorial)),
      category: a.category,
      author: 'RM Hospital editorial preview',
      reviewer: 'Clinical review pending',
      seoTitle: a.seoTitle || healthSeoTitles[a.slug] || a.title,
      seoDescription: a.summary,
      updatedAt: a.editorial.updated,
      editorial: a.editorial,
    })),
  ...services
    .slice(0, 4)
    .map((s) =>
      entry(
        'service',
        s.slug,
        s.title,
        s.description,
        `${s.description}\n\nA consultation is an opportunity to discuss your concerns, understand the next steps and ask questions about your care. Bring relevant previous records and a list of current medicines.\n\nThis department is part of the local website preview. Confirmed hospital services will replace this content before publication.`,
      ),
    ),
  ...articles.map((a) => ({
    ...entry('article', a.slug, a.title, a.intro, a.body.join('\n\n')),
    category: a.category,
    author: 'RM Hospital editorial preview',
    reviewer: 'Clinical review pending',
  })),
  entry(
    'page',
    'facility-reception',
    'A welcoming reception',
    'A calm first point of contact for your visit.',
    'The reception team can help with registration, appointment queries and finding the right consultation area. This is illustrative facility content for the local preview.',
  ),
  entry(
    'page',
    'facility-consultations',
    'Space for a conversation',
    'A considered setting for discussing your care.',
    'Consultation information, timings and visit preparation are brought together so you can arrive with a clear idea of your next step. This is local preview content.',
  ),
  entry(
    'page',
    'facility-support',
    'Patient support, close by',
    'Help with appointments, records and billing.',
    'Patient support brings everyday visit questions into one place. Contact reception for assistance with your appointment, released documents or billing. This is local preview content.',
  ),
];

// Different decorative photographs for different placements. Portraits are identity illustrations.
export const showcaseMedia: Record<string, { src: string; alt: string }> = {
  ...Object.fromEntries(
    doctors.map((d) => [
      `doctor-${d.slug}`,
      { src: `/images/${d.slug}.webp`, alt: `Illustrative portrait for the fictional ${d.name}` },
    ]),
  ),
  'article-prepare-for-your-visit': {
    src: '/images/patient-guide.webp',
    alt: 'Illustrative patient preparing for a hospital visit',
  },
  'article-understanding-follow-ups': {
    src: '/images/consultation.webp',
    alt: 'Illustrative clinician and patient discussing follow-up care',
  },
  'article-booking-guide': {
    src: '/images/reception.webp',
    alt: 'Illustrative reception area for planning a hospital visit',
  },
  'home-hero': { src: '/images/care-team.webp', alt: 'Illustrative care team in a bright clinical setting' },
  'about-hero': {
    src: '/images/reception.webp',
    alt: 'Illustrative hospital reception; local design preview',
  },
  'about-content': {
    src: '/images/consultation.webp',
    alt: 'Illustrative conversation between a clinician and patient',
  },
  'patient-information-hero': {
    src: '/images/patient-guide.webp',
    alt: 'Illustrative patient preparing for a hospital visit',
  },
};
