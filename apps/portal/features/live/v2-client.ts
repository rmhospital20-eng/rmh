export async function v2<T = unknown>(path: string, data?: unknown): Promise<T> {
  const form = typeof FormData !== 'undefined' && data instanceof FormData;
  const r = await fetch('/api/v2/' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: data === undefined || form ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : form ? data : JSON.stringify(data),
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const j = await r.json().catch(() => null);
  // Stable machine-readable code (STEP_UP_REQUIRED, LAST_ADMIN_PROTECTED) so the UI can prompt instead of failing.
  if (!r.ok)
    throw Object.assign(new Error(j?.error || 'Operation unavailable.'), {
      code: j?.code as string | undefined,
    });
  return j as T;
}
