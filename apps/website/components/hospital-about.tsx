import { Button, L } from '@hms/ui';
import { PageHero } from './page-hero';
import type { PublicEntry, PublicDoctor } from '../lib/live';

export async function HospitalAbout({ entries, doctor }: { entries: PublicEntry[]; doctor?: PublicDoctor }) {
  const published = entries.find((e) => e.kind === 'page' && e.slug === 'about');
  return (
    <>
      <PageHero title="About RM Hospital" parts={['about']} />
      <section className="site-container site-section reading-width">
        {published ? (
          <>
            <h2>
              <L en={published.title} hi={published.titleHi} />
            </h2>
            <p>
              <L en={published.body} hi={published.bodyHi} />
            </p>
          </>
        ) : (
          <p>
            <L en="Contact the hospital for more information." hi="अधिक जानकारी के लिए अस्पताल से संपर्क करें।" />
          </p>
        )}
        {doctor && (
          <Button href={`/doctors/${doctor.slug}`}>
            <L en="Meet our principal doctor" hi="हमारे प्रमुख चिकित्सक से मिलें" />
          </Button>
        )}
      </section>
    </>
  );
}
