import { brand, Button, Icon, L } from '@hms/ui';
import { publicCatalog, publicSettings, demoPublic } from '../lib/live';
import { patientActions } from '../lib/patient-actions';
import { portalUrl } from '../lib/config';
import { LocationMap } from './location-map';
import { WhatsAppContact } from './whatsapp';
import { CallbackForm } from './callback';

export async function ContactExperience() {
  const [s, catalog] = await Promise.all([publicSettings(), publicCatalog()]);
  const actions = patientActions(catalog, s, demoPublic);
  const draft = demoPublic ? (await import('../lib/identity-drafts')).identityDrafts() : null;
  return (
    <div className="contact-page-layout">
      <div className="contact-experience">
        <section className="contact-details">
          <p className="eyebrow">
            <L en="Visit & contact" hi="मुलाकात और संपर्क" />
          </p>
          <h2>
            <L en={s.name || brand.officialName} hi={s.hindiName || brand.hindiName} />
          </h2>
          <p>
            <L
              en="Speak with reception about appointments, consultation timings or directions."
              hi="अपॉइंटमेंट, परामर्श के समय या रास्ते के बारे में रिसेप्शन से बात करें।"
            />
          </p>
          <dl className="contact-detail-list">
            <div>
              <dt>
                <Icon name="map" />
                <L en="Visit us" hi="हमारा पता" />
              </dt>
              <dd>
                {s.address ? (
                  <L
                    en={s.address}
                    hi={draft ? 'रौज़ा रोड, विद्यासागर स्कूल के पास, सासाराम, रोहतास, बिहार' : s.address}
                  />
                ) : (
                  <L en="Ask reception for directions." hi="रास्ते के लिए रिसेप्शन से पूछें।" />
                )}
              </dd>
            </div>
            {s.phone && (
              <div>
                <dt>
                  <Icon name="phone" />
                  <L en="Phone" hi="फ़ोन" />
                </dt>
                <dd>
                  <a href={`tel:${s.phone}`}>{s.phone}</a>
                </dd>
              </div>
            )}
            {s.email && (
              <div>
                <dt>
                  <L en="Email" hi="ईमेल" />
                </dt>
                <dd>
                  <a href={`mailto:${s.email}`}>{s.email}</a>
                </dd>
              </div>
            )}
            {draft && (
              <div>
                <dt>
                  <Icon name="clock" />
                  <L en="Consultation hours" hi="परामर्श का समय" />
                </dt>
                <dd>
                  <strong>
                    {draft.master.hospital.doctorConsultationSchedule.value.start}–
                    {draft.master.hospital.doctorConsultationSchedule.value.end}
                  </strong>
                  <br />
                  <L en="Weekly closing: Saturday" hi="साप्ताहिक अवकाश: शनिवार" />
                </dd>
              </div>
            )}
            {!draft && s.hours && (
              <div>
                <dt>
                  <L en="Opening hours" hi="खुलने का समय" />
                </dt>
                <dd>{s.hours}</dd>
              </div>
            )}
          </dl>
          {s.appointmentPhone && s.appointmentPhone !== s.phone && <p><L en="Appointment enquiries" hi="अपॉइंटमेंट की जानकारी" />: <a href={`tel:${s.appointmentPhone}`}>{s.appointmentPhone}</a></p>}
          <div className="contact-inline-actions">
            {s.phone && (
              <Button href={`tel:${s.phone}`} icon="phone">
                <L en="Call hospital" hi="अस्पताल को फ़ोन करें" />
              </Button>
            )}
            {s.whatsapp && <WhatsAppContact inline />}
            {actions.access && (
              <Button href={`${portalUrl}/manage-booking`} variant="secondary">
                <L en="Manage booking" hi="बुकिंग प्रबंधित करें" />
              </Button>
            )}
          </div>
        </section>
        <aside className="surface visit-assistance">
          <Icon name="calendar" size={26} />
          <h2>
            <L en="Before you set out" hi="निकलने से पहले" />
          </h2>
          <p>
            <L
              en="Keep your appointment confirmation and any relevant previous records handy. Ask reception about arrival and accessibility needs."
              hi="अपॉइंटमेंट की पुष्टि और संबंधित पुराने रिकॉर्ड साथ रखें। आने के समय और पहुँच से जुड़ी आवश्यकताओं के बारे में रिसेप्शन से पूछें।"
            />
          </p>
          <Button href="/patient-information" variant="secondary">
            <L en="Prepare for your visit" hi="मुलाकात की तैयारी करें" />
          </Button>
          {!demoPublic && process.env.HMS_CALLBACK_ENABLED === 'true' && (
            <CallbackForm demo={false} portalUrl={portalUrl} />
          )}
        </aside>
      </div>
      {(s.mapQuery || s.address) && (
        <section className="contact-map-section">
          <h2>
            <L en="Find your way here" hi="यहाँ पहुँचने का रास्ता" />
          </h2>
          <LocationMap query={s.mapQuery || s.address!} />
        </section>
      )}
    </div>
  );
}
