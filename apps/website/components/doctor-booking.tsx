import { Button, L } from '@hms/ui';
import type { PublicDoctor } from '../lib/live';
import { portalUrl } from '../lib/config';

export function DoctorBookingAction({ doctor }: { doctor: PublicDoctor }) {
  return doctor.bookingAvailable && !doctor.preview ? (
    <Button href={`${portalUrl}/book?doctor=${encodeURIComponent(doctor.slug)}`} icon="calendar">
      <L en="Book consultation" hi="परामर्श के लिए समय लें" />
    </Button>
  ) : null;
}
