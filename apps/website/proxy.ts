import { NextRequest, NextResponse } from 'next/server';
import { resolveContentMode } from './lib/content-mode';
/** Stable language URLs; the public website remains separate from the portal/PWA. */
export function proxy(request: NextRequest) {
  const imageRequest = request.nextUrl.pathname === '/_next/image';
  let assetPath = imageRequest ? request.nextUrl.searchParams.get('url') || '' : request.nextUrl.pathname;
  try {
    assetPath = new URL(decodeURIComponent(assetPath), 'http://localhost').pathname;
  } catch {
    /* Malformed paths are handled by the router. */
  }
  // Development media must never enter the persistent Next image optimizer cache.
  if (imageRequest && (assetPath.startsWith('/api/development-media') || /^\/media\/approved\/[0-9a-f-]{36}\.webp$/i.test(assetPath))) {
    return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  if (assetPath.startsWith('/images/') || imageRequest) {
    if (assetPath.startsWith('/images/') && resolveContentMode(process.env) !== 'development') {
      return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.next();
  }
  const url = request.nextUrl.clone(),
    match = url.pathname.match(/^\/(en|hi)(\/|$)/),
    language =
      match?.[1] || url.searchParams.get('lang') || request.cookies.get('hms-language')?.value || 'en';
  const headers = new Headers(request.headers);
  headers.set('x-hms-language', language === 'hi' ? 'hi' : 'en');
  const publicPath = match ? url.pathname.slice(3) || '/' : url.pathname;
  if (/^\/blog\/?$/.test(publicPath)) {
    url.pathname = `/${language === 'hi' ? 'hi' : 'en'}/health-library`;
    url.searchParams.delete('lang');
    return NextResponse.redirect(url, 308);
  }
  const blogArticle = publicPath.match(/^\/blog\/([^/]+)\/?$/);
  if (blogArticle) {
    url.pathname = `/${language === 'hi' ? 'hi' : 'en'}/health-library/${blogArticle[1]}`;
    url.searchParams.delete('lang');
    return NextResponse.redirect(url, 308);
  }
  if (match) {
    url.pathname = url.pathname.slice(3) || '/';
    url.searchParams.set('lang', language);
    return NextResponse.rewrite(url, { request: { headers } });
  }
  return NextResponse.next({ request: { headers } });
}
export const config = {
  matcher: ['/((?!api|_next|branding|media|favicon|robots.txt|sitemap.xml).*)', '/_next/image'],
};
