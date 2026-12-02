import 'server-only';
import { services, articles } from '@hms/types';
import { brand } from '@hms/ui';
import { healthDrafts, editorialBody, healthSeoTitles } from './health-articles';
import type { Catalog, HospitalPublicSettings, PublicEntry } from './live';
import { identityDrafts } from './identity-drafts';
const { master, content } = identityDrafts();
const h = master.hospital;
const principal = master.doctor;
// Translation of the three existing homepage article summaries, isolated with the drafts.
const homeHealthHindi: Record<string, { titleHi: string; summaryHi: string; imageAltHi: string }> = {
  'cold-flu-symptoms-home-care': {
    titleHi: 'सर्दी या फ्लू? लक्षण, घर पर देखभाल और सहायता कब लें',
    summaryHi:
      'अंतर समझें, सामान्य लक्षणों में सुरक्षित देखभाल करें और जानें कि सर्दी की बीमारी में चिकित्सा सहायता कब आवश्यक है।',
    imageAltHi: 'घर में पानी, टिश्यू और थर्मामीटर का उदाहरणात्मक चित्र',
  },
  'dengue-symptoms-warning-signs-prevention': {
    titleHi: 'डेंगू: लक्षण, चेतावनी के संकेत और मच्छरों से बचाव',
    summaryHi:
      'जानें कि किन लक्षणों के बारे में चिकित्सक से बात करें और बुखार कम होना हमेशा जोखिम समाप्त होने का संकेत क्यों नहीं है।',
    imageAltHi: 'जाली वाली खिड़की के पास मच्छरदानी से सुरक्षित बिस्तर का उदाहरणात्मक चित्र',
  },
  'diarrhoea-ors-dehydration-care': {
    titleHi: 'दस्त और निर्जलीकरण: तरल पदार्थ, ओआरएस और चेतावनी के संकेत',
    summaryHi: 'शरीर में तरल पदार्थ की कमी पूरी करने, पैकेट वाले ओआरएस के सही उपयोग और निर्जलीकरण पहचानने की जानकारी।',
    imageAltHi: 'पीने का पानी, ढका जग और ओआरएस के पैकेट का उदाहरणात्मक चित्र',
  },
};

// EDIT THESE PLACEHOLDERS HERE. This source is used only by the local design preview.
// Approved operational content continues to come from the database.
export const showcaseSettings: HospitalPublicSettings = {
  name: brand.officialName,
  address: h.fullAddress.value,
  phone: h.primaryPhone.value,
  whatsapp: h.whatsapp.value,
  description: content.pages.home.blocks.introduction.en,
  arrivalInstructions:
    'Follow the arrival instructions in your confirmation and bring relevant previous records.',
  preview: true,
  launchReady: false,
  timezone: 'Asia/Kolkata',
};

export const showcaseCatalog: Catalog = {
  branchId: '',
  bookingEnabled: false,
  onlineEnabled: false,
  timezone: 'Asia/Kolkata',
  doctors: [
    {
      id: '',
      slug: 'dr-ambedkar-ranjan',
      name: principal.displayName.value,
      nameHi: principal.hindiName.value,
      role: principal.role.value.en,
      roleHi: principal.role.value.hi,
      specialty: '',
      principal: true,
      preview: true,
      bookingAvailable: false,
      feePaise: h.consultationFee.value.amount * 100,
      bio: content.pages.doctor.blocks.shortBiography.en,
      bioHi: content.pages.doctor.blocks.shortBiography.hi,
      qualifications: principal.qualifications.value.join(', '),
    },
  ],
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
      titleHi: homeHealthHindi[a.slug]?.titleHi,
      summaryHi: homeHealthHindi[a.slug]?.summaryHi,
      category: a.category,
      author: 'RM Hospital',
      reviewer: undefined,
      seoTitle: a.seoTitle || healthSeoTitles[a.slug] || a.title,
      seoDescription: a.summary,
      updatedAt: a.editorial.updated,
      editorial: { ...a.editorial, imageAltHi: homeHealthHindi[a.slug]?.imageAltHi },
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
    author: 'RM Hospital',
    reviewer: undefined,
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
].filter((e) => e.kind !== 'service' && !e.slug.startsWith('facility-'));

// Different decorative photographs for different placements. Portraits are identity illustrations.
export const showcaseMedia: Record<string, { src: string; alt: string }> = {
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
