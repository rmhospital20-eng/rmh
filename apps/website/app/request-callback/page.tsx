import { PageHero } from '../../components/page-hero';
import { CallbackForm } from '../../components/callback';
import { demoPublic } from '../../lib/live';
import { portalUrl } from '../../lib/config';
import { Button, L } from '@hms/ui';
export const metadata = {
  title: 'Request a callback',
  description: 'Contact hospital reception for booking and general inquiries.',
};
export default function Page() {
  return (
    <>
      <PageHero
        title="Request a callback"
        description="A simple way to get a little help with your visit."
        parts={['request-callback']}
      />
      <section className="site-container site-section callback-page">
        <div>
          <span className="eyebrow">
            <L en="Patient support" hi="रोगी सहायता" />
          </span>
          <h2>
            <L en="Speak with our reception team" hi="हमारी रिसेप्शन टीम से बात करें" />
          </h2>
          <p>
            <L
              en="Reception can help with appointments, visit timings and billing enquiries."
              hi="अपॉइंटमेंट, मुलाकात के समय और बिल संबंधी प्रश्नों में रिसेप्शन सहायता कर सकता है।"
            />
          </p>
          <Button href="/contact" variant="secondary">
            <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
          </Button>
        </div>
        <CallbackForm demo={demoPublic} portalUrl={portalUrl} />
      </section>
    </>
  );
}
