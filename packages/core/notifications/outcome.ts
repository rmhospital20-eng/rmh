export type NotificationOutcome = { state: 'sent' | 'retry' | 'dead_letter'; provider: string };
/** 'sent' is provider acceptance, never a delivery receipt. Unknown outcomes need explicit review. */
export function notificationOutcome(status: number, payload: unknown): NotificationOutcome {
  if (status === 429 || status >= 500) return { state: 'retry', provider: 'temporary_provider_failure' };
  if (status < 200 || status >= 300) return { state: 'dead_letter', provider: 'provider_rejected' };
  const d = payload as { id?: unknown; sid?: unknown; messages?: { id?: unknown }[] } | null;
  const id = d?.id || d?.sid || (Array.isArray(d?.messages) ? d.messages[0]?.id : undefined);
  return typeof id === 'string' && new RegExp('^[A-Za-z0-9._=+/-]{1,200}$').test(id)
    ? { state: 'sent', provider: id }
    : { state: 'dead_letter', provider: 'delivery_unknown' };
}
