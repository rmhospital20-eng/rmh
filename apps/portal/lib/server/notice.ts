import 'server-only';
import { rpc, scope, type sessionClient } from './supabase';

type Client = Awaited<ReturnType<typeof sessionClient>>;

/**
 * Version of the privacy policy the hospital has published. Reception stamps it on each consent record they take, so
 * it is read from the database, the same place patients see the policy, instead of a separate setting to keep in sync.
 */
export async function privacyNoticeVersion(client: Client): Promise<string> {
  const policies = await rpc<{ kind: string; version: string }[] | null>(client, 'hms_public_policies', {
    p_slug: scope().p_slug,
  });
  const privacy = policies?.find((p) => p.kind === 'privacy');
  if (!privacy?.version) throw new Error('PRIVACY_POLICY_REQUIRED');
  return privacy.version;
}
