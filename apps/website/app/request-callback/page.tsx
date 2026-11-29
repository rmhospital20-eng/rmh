import { PageHero } from '../../components/page-hero';
import { CallbackForm } from '../../components/callback';
import { demoPublic } from '../../lib/live';
import { portalUrl } from '../../lib/config';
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
          <span className="eyebrow">Patient support</span>
          <h2>Speak with our reception team</h2>
          <p>
            Leave your contact information for a non-urgent inquiry. The reception team can help you with
            appointments, opening hours and billing.
          </p>
        </div>
        <CallbackForm demo={demoPublic} portalUrl={portalUrl} />
      </section>
    </>
  );
}
