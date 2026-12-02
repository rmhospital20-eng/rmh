'use client';
import { Button, L } from '@hms/ui';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="site-container site-section reading-width error-state">
      <h1>
        <L en="We could not load this page" hi="यह पृष्ठ नहीं खुल सका" />
      </h1>
      <p>
        <L en="Please try again or return to the homepage." hi="कृपया दोबारा प्रयास करें या मुखपृष्ठ पर जाएँ।" />
      </p>
      <div className="contact-inline-actions">
        <Button onClick={reset}>
          <L en="Try again" hi="दोबारा प्रयास करें" />
        </Button>
        <Button href="/" variant="secondary">
          <L en="Home" hi="मुखपृष्ठ" />
        </Button>
      </div>
    </section>
  );
}
