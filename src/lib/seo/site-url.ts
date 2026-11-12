// The public address of the site. Kept apart from src/lib/env.ts (which is
// server-only) so that metadata helpers can also be used from client code.
// NEXT_PUBLIC_SITE_URL is inlined when the site is built: set it before `npm run build`.

const FALLBACK_SITE_URL = 'http://localhost:3000';

/** The site's origin without a trailing slash, e.g. "https://www.example.in". */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || FALLBACK_SITE_URL).replace(/\/+$/, '');
}

/** The absolute address of a path on this site. "/" gives the origin itself. */
export function absoluteUrl(path: string): string {
  const base = siteUrl();
  if (path === '/' || path === '') return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
