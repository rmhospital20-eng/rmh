import { NextRequest, NextResponse } from 'next/server';
/** Stable language URLs; the public website remains separate from the portal/PWA. */
export function proxy(request: NextRequest) {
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
  url.searchParams.set('lang', language === 'hi' ? 'hi' : 'en');
  return NextResponse.rewrite(url, { request: { headers } });
}
export const config = {
  matcher: ['/((?!api|_next|branding|images|media|favicon|robots.txt|sitemap.xml).*)'],
};
