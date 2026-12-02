import { Button, L } from '@hms/ui';
import { PageHero } from './page-hero';
import { bookingGuidance, visitGuidance } from '../lib/patient-guidance';
import { publicCatalog, publicSettings, demoPublic } from '../lib/live';
import { patientActions } from '../lib/patient-actions';
import { portalUrl } from '../lib/config';
export async function PatientSupport({ booking = false }: { booking?: boolean }) {
  const [settings, catalog] = await Promise.all([publicSettings(), publicCatalog()]);
  const actions = patientActions(catalog, settings, demoPublic);
  const blocks = booking ? bookingGuidance : visitGuidance;
  return (
    <>
      <PageHero
        title={booking ? 'Booking guide' : 'Patient information'}
        description={
          booking
            ? 'A clear guide to choosing, reviewing and managing your appointment.'
            : 'Practical help before, during and after your visit.'
        }
        parts={[booking ? 'booking-guide' : 'patient-information']}
      />
      <div className="site-container site-section support-layout">
        <ol className={`guidance-grid ${booking ? 'guidance-steps' : ''}`}>
          {blocks.map((b, i) => (
            <li className="surface guidance-card" key={b.en}>
              <span className="guidance-number" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h2>
                <L en={b.en} hi={b.hi} />
              </h2>
              <p>
                <L en={b.body} hi={b.bodyHi} />
              </p>
            </li>
          ))}
        </ol>
        <aside className="surface visit-assistance">
          <h2>
            <L en="Help with your next step" hi="अगले कदम में सहायता" />
          </h2>
          <p>
            <L
              en="Speak with reception if you need help preparing for or managing your visit."
              hi="मुलाकात की तैयारी या प्रबंधन में सहायता के लिए रिसेप्शन से बात करें।"
            />
          </p>
          <div className="stack">
            <Button href="/contact" variant="secondary">
              <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
            </Button>
            {actions.access && (
              <Button href={`${portalUrl}/manage-booking`} variant="secondary">
                <L en="Manage booking" hi="बुकिंग प्रबंधित करें" />
              </Button>
            )}
            <Button href={booking ? '/patient-information' : '/booking-guide'} variant="secondary">
              <L
                en={booking ? 'Patient information' : 'Booking guide'}
                hi={booking ? 'रोगी जानकारी' : 'बुकिंग मार्गदर्शिका'}
              />
            </Button>
          </div>
        </aside>
      </div>
    </>
  );
}
