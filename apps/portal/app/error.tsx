'use client';
import { Button, L } from '@hms/ui';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="booking-container stack">
      <h1>
        <L en="The service is temporarily unavailable" hi="यह सेवा अभी उपलब्ध नहीं है" />
      </h1>
      <p>
        <L
          en="Your request could not be completed. Check the current status before repeating a payment or booking."
          hi="अनुरोध पूरा नहीं हुआ। भुगतान या बुकिंग दोहराने से पहले वर्तमान स्थिति जाँचें।"
        />
      </p>
      <Button onClick={reset}>Try again</Button>
      <Button href="/my-bookings" variant="secondary">
        My appointments
      </Button>
      <Button href="/login" variant="secondary">
        Staff login
      </Button>
    </main>
  );
}
