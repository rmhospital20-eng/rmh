import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { rpc, sessionClient } from '../../../lib/server/supabase';
export const dynamic = 'force-dynamic';
const options = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/api/display',
  maxAge: 30 * 86400,
};
const answer = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  });
export async function GET() {
  try {
    const secret = (await cookies()).get('hms-display')?.value;
    if (!secret) return answer({ error: 'Pair this display using a display credential.' }, 401);
    return answer(await rpc(await sessionClient(), 'hms_product_display', { p_secret: secret }));
  } catch {
    return answer(
      { error: 'Display access expired, was revoked or is unavailable. Pair again or contact reception.' },
      403,
    );
  }
}
export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== req.nextUrl.origin) return answer({ error: 'Request not allowed.' }, 403);
  try {
    const raw = await req.text();
    if (raw.length > 300) return answer({ error: 'Invalid credential.' }, 400);
    const body = JSON.parse(raw),
      store = await cookies();
    if (body.action === 'logout') {
      store.delete({ name: 'hms-display', path: '/api/display' });
      return answer({ paired: false });
    }
    if (typeof body.secret !== 'string' || !/^[a-f0-9]{64}$/.test(body.secret))
      return answer({ error: 'Invalid credential.' }, 400);
    await rpc(await sessionClient(), 'hms_product_display', { p_secret: body.secret });
    store.set('hms-display', body.secret, options);
    return answer({ paired: true });
  } catch {
    return answer({ error: 'Unable to pair. Check the credential or contact reception.' }, 403);
  }
}
