import { Icon, L, LanguageLink } from '@hms/ui';
import { PageHero } from './page-hero';
import { ApprovedMedia } from './approved-media';
import { DoctorBookingAction } from './doctor-booking';
import { demoPublic, type PublicDoctor } from '../lib/live';
import { publicMedia } from '../lib/media';
import { MediaCarousel } from './media-community';
import { HospitalCopy } from './hospital-copy';
export async function DoctorProfile({
  doctor: d,
  language,
}: {
  doctor: PublicDoctor;
  language: 'en' | 'hi';
}) {
  const draft = demoPublic ? (await import('../lib/identity-drafts')).identityDrafts() : null;
  return (
    <>
      <PageHero
        title={language === 'hi' ? d.nameHi || d.name : d.name}
        description={d.preview ? (language === 'hi' ? d.roleHi : d.role) : d.specialty}
        parts={['doctors', d.slug]}
      />
      <div className="site-container site-section detail-grid">
        <article className="surface detail-card doctor-profile">
          <ApprovedMedia
            slot={'doctor-' + d.slug}
            className="doctor-primary-photo"
            fallback={
              <div className="principal-portrait-fallback" aria-hidden="true">
                <Icon name="stethoscope" size={48} />
              </div>
            }
          />
          <h2>
            <L en="About the doctor" hi="चिकित्सक के बारे में" />
          </h2>
          {d.bio && (
            <p>
              <HospitalCopy en={d.bio} hi={d.bioHi} />
            </p>
          )}
          {!d.preview && d.qualifications && (
            <section>
              <h3>
                <L en="Qualifications" hi="योग्यताएँ" />
              </h3>
              <p>{d.qualifications}</p>
            </section>
          )}
          {!d.preview && d.registrationNumber && (
            <p>
              <L en="Medical registration" hi="चिकित्सा पंजीकरण" />: {d.registrationNumber}
            </p>
          )}
          {!d.preview && d.experience && (
            <section>
              <h3>
                <L en="Previous professional experience" hi="पूर्व पेशेवर अनुभव" />
              </h3>
              <p>{d.experience}</p>
            </section>
          )}
          {!d.preview && d.interests && (
            <section>
              <h3>
                <L en="Clinical interests" hi="चिकित्सा संबंधी रुचियाँ" />
              </h3>
              <p>{d.interests}</p>
            </section>
          )}
          {!d.preview && d.languages && (
            <p>
              <L en="Languages spoken" hi="बोली जाने वाली भाषाएँ" />: {d.languages}
            </p>
          )}
        </article>
        <aside className="surface detail-card profile-booking">
          <h2>
            <L en="Consultation information" hi="परामर्श की जानकारी" />
          </h2>
          {!d.preview && (
            <p>
              <L en="Consultation fee" hi="परामर्श शुल्क" />:{' '}
              {new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
                style: 'currency',
                currency: 'INR',
                maximumFractionDigits: 0,
              }).format(d.feePaise / 100)}
            </p>
          )}
          {draft && (
            <>
              <p>
                <L en="Consultation hours" hi="परामर्श का समय" />:{' '}
                {draft.master.hospital.doctorConsultationSchedule.value.start}–
                {draft.master.hospital.doctorConsultationSchedule.value.end}
              </p>
              <p>
                <L en="Weekly closing: Saturday" hi="साप्ताहिक अवकाश: शनिवार" />
              </p>
            </>
          )}
          {!d.preview && !!d.schedule?.length && (
            <ul>
              {d.schedule.map((s, i) => (
                <li key={i}>
                  <L
                    en={
                      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
                        s.weekday
                      ]
                    }
                    hi={['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'][s.weekday]}
                  />{' '}
                  {s.start.slice(0, 5)}–{s.end.slice(0, 5)}
                </li>
              ))}
            </ul>
          )}
          <DoctorBookingAction doctor={d} />
          <LanguageLink className="learn-link" href="/contact">
            <L en="Contact for visit assistance" hi="मुलाकात की सहायता के लिए संपर्क करें" /> →
          </LanguageLink>
        </aside>
      </div>
      <MediaCarousel
        stories={(await publicMedia()).filter((s) => s.doctorSlug === d.slug && (demoPublic || !d.preview))}
        related
        autoPlay
      />
    </>
  );
}
