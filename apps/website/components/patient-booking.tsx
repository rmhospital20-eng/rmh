import { Button, L } from '@hms/ui';
import { portalUrl } from '../lib/config';
export function PatientBooking({ enabled, compact = false }: { enabled: boolean; compact?: boolean }) {
  return (
    <Button href={enabled ? `${portalUrl}/book` : '/contact'} icon="calendar">
      <L
        en={enabled ? (compact ? 'Book appointment' : 'Book an appointment') : 'Appointments'}
        hi={enabled ? 'अपॉइंटमेंट बुक करें' : 'अपॉइंटमेंट'}
      />
    </Button>
  );
}
