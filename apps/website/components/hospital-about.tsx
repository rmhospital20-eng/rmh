import { Button, L, LanguageLink } from '@hms/ui';
import { PageHero } from './page-hero';
import type { PublicEntry, PublicDoctor } from '../lib/live';

const blocks = (text?: string | null) =>
  (text || '')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

export async function HospitalAbout({ entries, doctor }: { entries: PublicEntry[]; doctor?: PublicDoctor }) {
  const published = entries.find((e) => e.kind === 'page' && e.slug === 'about');
  const en = blocks(published?.body);
  // Hindi blocks pair with English blocks by position; if the counts differ, English is shown for both.
  const hi = blocks(published?.bodyHi);
  return (
    <>
      <PageHero title="About RM Hospital" parts={['about']} />
      <section className="site-container site-section reading-width about-copy">
        {published ? (
          en.map((block, index) => {
            const other = hi.length === en.length ? hi[index] : block;
            return block.startsWith('## ') ? (
              <h2 key={index}>
                <L en={block.slice(3)} hi={other.replace(/^## /, '')} />
              </h2>
            ) : (
              <p key={index}>
                <L en={block} hi={other} />
              </p>
            );
          })
        ) : (
          <p>
            <L en="Contact the hospital for more information." hi="अधिक जानकारी के लिए अस्पताल से संपर्क करें।" />
          </p>
        )}
        <p>
          <LanguageLink href="/services">
            <L en="Our services" hi="हमारी सेवाएँ" />
          </LanguageLink>{' '}
          ·{' '}
          <LanguageLink href="/facilities">
            <L en="Facilities" hi="सुविधाएँ" />
          </LanguageLink>{' '}
          ·{' '}
          <LanguageLink href="/media-community">
            <L en="Media & Community" hi="मीडिया और समुदाय" />
          </LanguageLink>{' '}
          ·{' '}
          <LanguageLink href="/contact">
            <L en="Contact and directions" hi="संपर्क और रास्ता" />
          </LanguageLink>
        </p>
        {doctor && (
          <Button href={`/doctors/${doctor.slug}`}>
            <L en="Meet our principal doctor" hi="हमारे प्रमुख चिकित्सक से मिलें" />
          </Button>
        )}
      </section>
    </>
  );
}
