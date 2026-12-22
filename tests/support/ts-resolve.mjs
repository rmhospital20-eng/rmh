// Test-only: the portal sources use bundler-style extensionless relative imports (`./local-development`).
// Node's own resolver needs the extension, so retry a failed relative specifier with `.ts`.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && !/\\.[cm]?[jt]s$/.test(specifier))
      return next(specifier + '.ts', context);
    throw error;
  }
}`),
  import.meta.url,
);
