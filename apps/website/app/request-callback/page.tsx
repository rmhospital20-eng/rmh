import { PageHero } from '../../components/page-hero';
import { CallbackForm } from '../../components/callback';
import { publicLive } from '../../lib/live';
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
        description="Our reception team is here to help you plan your visit."
        parts={['request-callback']}
      />
      <section className="site-container section callback-page">
        <div>
          <span className="eyebrow">We are here to help</span>
          <h2>Speak with our reception team</h2>
          <p>
            Leave your contact information for a non-urgent inquiry. The reception team can help you with
            appointments, opening hours and billing.
          </p>
        </div>
        <CallbackForm demo={!publicLive} portalUrl={portalUrl} />
      </section>
    </>
  );
}
