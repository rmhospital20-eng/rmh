// Replace files here when approved hospital photography is supplied; keep routes unchanged.
export const photos = {
  team: {
    src: '/images/care-team.webp',
    alt: 'Illustrative care team in a bright clinic',
    position: 'center 38%',
  },
  consultation: {
    src: '/images/consultation.webp',
    alt: 'Illustrative doctor listening to a patient',
    position: 'center',
  },
  reception: {
    src: '/images/reception.webp',
    alt: 'Illustrative hospital reception welcoming visitors',
    position: 'center',
  },
  guide: {
    src: '/images/patient-guide.webp',
    alt: 'Illustrative patient preparing for an appointment at home',
    position: 'center',
  },
  'ananya-sharma': {
    src: '/images/ananya-sharma.webp',
    alt: 'AI portrait for the fictional Dr. Ananya Sharma profile',
    position: 'center 30%',
  },
  'arjun-mehta': {
    src: '/images/arjun-mehta.webp',
    alt: 'AI portrait for the fictional Dr. Arjun Mehta profile',
    position: 'center 30%',
  },
  'meera-rao': {
    src: '/images/meera-rao.webp',
    alt: 'AI portrait for the fictional Dr. Meera Rao profile',
    position: 'center 30%',
  },
};
export type PhotoKey = keyof typeof photos;
export function photoForPage(parts: string[]): PhotoKey {
  const [section, slug] = parts;
  if (section === 'doctors') return slug && slug in photos ? (slug as PhotoKey) : 'team';
  if (['contact', 'facilities', 'request-callback', 'policies'].includes(section)) return 'reception';
  if (section === 'health-library')
    return slug === 'understanding-follow-ups'
      ? 'consultation'
      : slug === 'booking-guide'
        ? 'reception'
        : 'guide';
  return section === 'services' ? 'consultation' : 'team';
}
