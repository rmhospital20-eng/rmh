import { Button, Icon, L } from '@hms/ui';
import { ApprovedMedia } from './approved-media';
import type { PublicDoctor } from '../lib/live';
import { HospitalCopy } from './hospital-copy';

export async function PrincipalDoctor({ doctor }: { doctor?: PublicDoctor }) {
  if (!doctor) return null;
  return (
    <section className="site-container site-section" aria-labelledby="principal-heading">
      <div className="principal-introduction">
        <ApprovedMedia
          slot={`doctor-${doctor.slug}`}
          className="principal-portrait"
          fallback={
            <div className="principal-portrait-fallback">
              <Icon name="stethoscope" size={48} />
            </div>
          }
        />
        <div className="principal-copy">
          <p className="eyebrow">
            <L en="Meet our principal doctor" hi="हमारे प्रमुख चिकित्सक से मिलें" />
          </p>
          <h2 id="principal-heading">
            <L en={doctor.name} hi={doctor.nameHi} />
          </h2>
          <p className="principal-role">
            <L en="Principal Doctor and Hospital Owner" hi="प्रमुख चिकित्सक एवं अस्पताल के स्वामी" />
          </p>
          {doctor.bio && (
            <p>
              <HospitalCopy en={doctor.bio} hi={doctor.bioHi} />
            </p>
          )}
          {!doctor.preview && doctor.qualifications && <p>{doctor.qualifications}</p>}

          <div className="principal-actions">
            <Button href={`/doctors/${doctor.slug}`} variant="secondary">
              <L en="View full profile" hi="पूरी प्रोफ़ाइल देखें" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
