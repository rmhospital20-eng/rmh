'use client';
import { Button, L } from '@hms/ui';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="site-container site-section reading-width">
      <h1>
        <L en="This page is temporarily unavailable" hi="यह पृष्ठ अभी उपलब्ध नहीं है" />
      </h1>
      <p>
        <L
          en="Please try again or contact reception for assistance with your visit."
          hi="फिर प्रयास करें या मुलाकात की सहायता के लिए रिसेप्शन से संपर्क करें।"
        />
      </p>
      <div className="live-public-actions">
        <Button onClick={reset}>Try again</Button>
        <Button href="/" variant="secondary">
          Return to website
        </Button>
      </div>
    </section>
  );
}
