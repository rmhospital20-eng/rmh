import { Button, L } from '@hms/ui';
import { PageHero } from './page-hero';
import { demoPublic, type PublicEntry, type PublicDoctor } from '../lib/live';
import { publicMedia } from '../lib/media';
import { MediaTimeline } from './media-community';
import { HospitalCopy } from './hospital-copy';

export async function HospitalAbout({ entries, doctor }: { entries: PublicEntry[]; doctor?: PublicDoctor }) {
  const published = entries.find((e) => e.kind === 'page' && e.slug === 'about');
  if (!demoPublic)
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
  const { identityDrafts } = await import('../lib/identity-drafts');
  const { master, content } = identityDrafts();
  const blocks = content.pages.about.blocks;
  return (
    <>
      <PageHero title="About RM Hospital" parts={['about']} />
      <section className="site-container site-section hospital-about">
        <div className="surface detail-card">
          <h2>
            <L en="Hospital introduction" hi="अस्पताल का परिचय" />
          </h2>
          <p>
            <HospitalCopy en={blocks.introduction.en} hi={blocks.introduction.hi} />
          </p>
          <h3>
            <L en="Leadership" hi="नेतृत्व" />
          </h3>
          <p>
            <HospitalCopy en={blocks.leadership.en} hi={blocks.leadership.hi} />
          </p>
          {doctor && (
            <Button href={`/doctors/${doctor.slug}`} variant="secondary">
              <L en="About the doctor" hi="चिकित्सक के बारे में" />
            </Button>
          )}
        </div>
        <div className="surface detail-card">
          <h2>
            <L en="Our mission" hi="हमारा उद्देश्य" />
          </h2>
          <p>
            <L en={master.hospital.mission.value.en} hi={master.hospital.mission.value.hi} />
          </p>
          <h2>
            <L en="Our vision" hi="हमारी दृष्टि" />
          </h2>
          <p>
            <L en={master.hospital.vision.value.en} hi={master.hospital.vision.value.hi} />
          </p>
        </div>
        <div className="surface detail-card">
          <h2>
            <L en="Community health awareness" hi="सामुदायिक स्वास्थ्य जागरूकता" />
          </h2>
          <p>
            <L
              en="Explore the hospital's media coverage and community health-awareness stories."
              hi="अस्पताल की मीडिया कवरेज और सामुदायिक स्वास्थ्य जागरूकता के विवरण पढ़ें।"
            />
          </p>
          <Button href="/media-community" variant="secondary">
            <L en="Explore media coverage" hi="मीडिया कवरेज देखें" />
          </Button>
        </div>
        <div className="surface detail-card about-history">
          <MediaTimeline stories={await publicMedia()} />
        </div>
        <nav className="about-links" aria-label="Hospital information">
          <Button href="/services" variant="secondary">
            <L en="Medical services" hi="चिकित्सा सेवाएँ" />
          </Button>
          <Button href="/contact" variant="secondary">
            <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
          </Button>
        </nav>
      </section>
    </>
  );
}
