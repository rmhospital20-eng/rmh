import 'server-only';
import { serviceClient } from './supabase';

/**
 * Denials the portal serves are reported to the database's security stream (hms_v5_record_denial). The database
 * validates the ids, derives the organisation from the verified actor's membership, throttles per actor and stores
 * only the route name, a code and the correlation id: never bodies, tokens, credentials or patient data.
 * Best effort by design: a failure here must never change or delay the response the caller already earned.
 */
export type DenialContext = { requestId: string; surface: string; path?: string; actor?: string };

// Codes that mean "this principal asked for something it may not do". Validation errors and missing sessions are not.
const RECORDED = new Set([
  'FORBIDDEN',
  'STEP_UP_REQUIRED',
  'RATE_LIMITED',
  'LAST_ADMIN_PROTECTED',
  'ROLE_DISABLED',
]);

export async function recordDenial(e: unknown, ctx: DenialContext): Promise<void> {
  const code = e instanceof Error ? e.message : '';
  if (!RECORDED.has(code) || !ctx.actor) return;
  try {
    const action = `${ctx.surface}/${ctx.path ?? ''}`
      .toLowerCase()
      .replace(/[^a-z0-9_./-]/g, '_')
      .slice(0, 80);
    await serviceClient().rpc('hms_v5_record_denial', {
      p_actor: ctx.actor,
      p_org: null,
      p_branch: null,
      p_action: action,
      p_code: code,
      p_correlation: ctx.requestId,
    });
  } catch {
    /* best effort */
  }
}
