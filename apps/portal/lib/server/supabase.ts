import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { HOSPITAL_BRANCH_CODE } from '@hms/types';
export function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('CONFIGURATION_REQUIRED');
  if (
    name === 'NEXT_PUBLIC_SUPABASE_URL' &&
    process.env.NODE_ENV !== 'production' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname)
  )
    throw new Error('CONFIGURATION_REQUIRED');
  return value;
}
export function scope() {
  return { p_slug: env('HMS_ORGANIZATION_SLUG'), p_branch: HOSPITAL_BRANCH_CODE };
}
// A correlation label sent with every database call of one request (x-request-id). The database keeps it as an UNTRUSTED
// label next to values it derives itself (session, transaction, actor); it is never used to authorise anything.
export async function sessionClient(requestId?: string) {
  const store = await cookies();
  return createServerClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    ...(requestId ? { global: { headers: { 'x-request-id': requestId } } } : {}),
    cookies: {
      getAll: () => store.getAll(),
      setAll: (values) => {
        try {
          values.forEach(({ name, value, options }) =>
            store.set(name, value, {
              ...options,
              httpOnly: true,
              sameSite: 'lax',
              secure: process.env.NODE_ENV === 'production',
            }),
          );
        } catch {
          /* Read-only server component: proxy refreshes session. */
        }
      },
    },
  });
}
export function serviceClient() {
  return createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
export async function rpc<T = unknown>(
  client: Awaited<ReturnType<typeof sessionClient>> | ReturnType<typeof serviceClient>,
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  // Fail-safe: database functions that commit their own denial answer HTTP 403 through PostgREST's response.status. If a
  // platform ever ignored that status, the denial would arrive as a normal 200; never let it be mistaken for data.
  if (
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    (data as { code?: unknown }).code === '42501' &&
    (data as { message?: unknown }).message === 'FORBIDDEN'
  )
    throw new Error('FORBIDDEN');
  return data as T;
}
export async function currentUser(client: Awaited<ReturnType<typeof sessionClient>>) {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error('AUTH_REQUIRED');
  return data.user;
}
export type StaffContext = {
  organizationId: string;
  branchId: string;
  name: string;
  roles: string[];
  permissions: string[];
  // Whether the hospital requires an authenticator. Display only (the database decides access); absent means required.
  mfaRequired?: boolean;
};
export async function staffContext(client: Awaited<ReturnType<typeof sessionClient>>) {
  await currentUser(client);
  const ctx = await rpc<StaffContext | null>(client, 'hms_staff_context', scope());
  if (!ctx) throw new Error('FORBIDDEN');
  return ctx;
}
