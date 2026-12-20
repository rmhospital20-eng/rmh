import { ExtendedWorkspace } from '../../../features/live/extended';
import { extraSection } from '../../../lib/extended-nav';
import { LiveWorkspace } from '../../../features/live/workspace';
import { staffContext, sessionClient, rpc } from '../../../lib/server/supabase';
import { redirect } from 'next/navigation';
import { notFound } from 'next/navigation';
import { websiteUrl } from '../../../lib/config';
import type { Role } from '@hms/types';
// Old addresses that still work: they go to the page that replaced them.
const renamed: Record<string, string> = {
  dashboard: 'overview',
  roles: 'team-management',
  staff: 'team-management',
};
export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ role: string; section?: string[] }>;
}) {
  const p = await params;
  const role = p.role as Role;
  if (!['doctor', 'staff', 'admin'].includes(role)) notFound();
  if ((p.section?.length || 0) > 1) notFound();
  let ctx;
  let client;
  try {
    client = await sessionClient();
    ctx = await staffContext(client);
  } catch {
    redirect('/login');
  }
  const hasRole =
    role === 'admin'
      ? ctx.roles.includes('super_admin')
      : role === 'doctor'
        ? ctx.roles.includes('doctor')
        : ctx.roles.some((r) => ['receptionist', 'billing', 'nurse', 'content_manager'].includes(r));
  if (!hasRole) redirect('/login');
  const requested = p.section?.[0];
  if (!requested) redirect(`/${role}/overview`);
  // The read-only team list only existed for administrators; other roles keep their own meaning of these names.
  if (requested === 'dashboard') redirect(`/${role}/overview`);
  if (role === 'admin' && renamed[requested]) redirect(`/admin/${renamed[requested]}`);
  const section = requested;
  // Display only: tells the screen whether to say "MFA verified". Anything unknown means the authenticator is required.
  const status = await rpc<{ mfaRequired?: boolean } | null>(client, 'hms_v5_onboarding_status', {}).catch(
    () => null,
  );
  const context = { ...ctx, mfaRequired: status?.mfaRequired !== false };
  if (extraSection(section)) return <ExtendedWorkspace role={role} section={section} context={context} />;
  return (
    <LiveWorkspace
      key={`${role}/${section}`}
      context={context}
      role={role}
      section={section}
      websiteUrl={websiteUrl}
    />
  );
}
