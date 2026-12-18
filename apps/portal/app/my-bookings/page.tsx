import { MyBookings } from '../../features/live/my-bookings';
import { websiteUrl } from '../../lib/config';
export const dynamic = 'force-dynamic';
export default function Page() {
  return <MyBookings websiteUrl={websiteUrl} />;
}
