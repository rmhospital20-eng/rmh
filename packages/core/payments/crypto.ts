import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
export function signatureValid(message: string, signature: string, secret: string) {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
export function digest(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}
/** True only for the real production deployment; previews, staging and local builds are never production. */
export function productionDeployment(env: Record<string, string | undefined>) {
  return (
    env.NODE_ENV === 'production' &&
    (env.VERCEL_ENV ? env.VERCEL_ENV === 'production' : true) &&
    env.VERCEL_GIT_COMMIT_REF !== 'staging'
  );
}
/** The key itself selects the mode: test keys work anywhere, live keys only on the production deployment. */
export function allowedPaymentKey(key: string, production: boolean) {
  return key.startsWith('rzp_test_') || (production && key.startsWith('rzp_live_'));
}
