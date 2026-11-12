import { NextResponse, type NextRequest } from 'next/server';

// Runs before every page request:
//  1. Sets a strict, nonce-based Content-Security-Policy.
//  2. Sends signed-out visitors away from the dashboard. This is a convenience
//     only: every dashboard page, server action and query checks the session
//     itself (src/lib/auth).

const SESSION_COOKIE = 'sh_session';

function contentSecurityPolicy(nonce: string, isDev: boolean, isHttps: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    // React sets inline style attributes for scroll-driven motion.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? ' ws:' : ''}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only over HTTPS. Sent over plain HTTP (a phone opening the PC's address
    // during a local trial) it would rewrite every script and stylesheet
    // request to https:// and the page would load without either.
    ...(isHttps ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const isDev = process.env.NODE_ENV !== 'production';
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const isHttps = (forwardedProto ?? request.nextUrl.protocol.replace(':', '')) === 'https';
  const csp = contentSecurityPolicy(nonce, isDev, isHttps);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const { pathname, search } = request.nextUrl;
  const isDashboard = pathname === '/admin' || pathname.startsWith('/admin/');
  const isLogin = pathname === '/admin/login';

  // Only page loads are redirected. A form post without a session is let
  // through so that the action's own session check answers it; redirecting a
  // POST would replay it against the sign-in page.
  const isPageLoad = request.method === 'GET' || request.method === 'HEAD';

  let response: NextResponse;
  if (isDashboard && !isLogin && isPageLoad && !request.cookies.has(SESSION_COOKIE)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/admin/login';
    loginUrl.search = `?next=${encodeURIComponent(pathname + search)}`;
    response = NextResponse.redirect(loginUrl);
  } else {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }

  response.headers.set('Content-Security-Policy', csp);
  if (isDashboard) {
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
}

export const config = {
  matcher: [
    {
      source:
        '/((?!_next/static|_next/image|media/|favicon.ico|icon.svg|apple-icon|robots.txt|sitemap.xml|manifest.webmanifest).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
