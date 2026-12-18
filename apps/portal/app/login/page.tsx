import { LiveLogin } from '../../features/live/login';
import { websiteUrl } from '../../lib/config';

export const dynamic = 'force-dynamic';
export default function Login() {
  return <LiveLogin websiteUrl={websiteUrl} />;
}
