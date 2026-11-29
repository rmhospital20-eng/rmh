import { isolatedSyntheticDevelopment } from '../../lib/server/local-development';
import { LiveBooking } from '../../features/live/booking';
import { Booking } from '../../features/booking';
import { demoEnabled, websiteUrl } from '../../lib/config';
export default async function Book({
  searchParams,
}: {
  searchParams: Promise<{ doctor?: string | string[] }>;
}) {
  const q = await searchParams;
  if (!demoEnabled) {
    return (
      <LiveBooking
        websiteUrl={websiteUrl}
        localSynthetic={isolatedSyntheticDevelopment()}
        initialDoctor={typeof q.doctor === 'string' ? q.doctor : undefined}
      />
    );
  }
  return (
    <Booking websiteUrl={websiteUrl} initialDoctor={typeof q.doctor === 'string' ? q.doctor : undefined} />
  );
}
