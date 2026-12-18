import { isolatedSyntheticDevelopment } from '../../lib/server/local-development';
import { LiveBooking } from '../../features/live/live-booking';
import { websiteUrl } from '../../lib/config';
export default async function Book({
  searchParams,
}: {
  searchParams: Promise<{ doctor?: string | string[] }>;
}) {
  const q = await searchParams;
  return (
    <LiveBooking
      websiteUrl={websiteUrl}
      localSynthetic={isolatedSyntheticDevelopment()}
      initialDoctor={typeof q.doctor === 'string' ? q.doctor : undefined}
    />
  );
}
