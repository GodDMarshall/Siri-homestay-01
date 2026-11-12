// Pure access rules for the dashboard: where a sign-in may send someone, and
// what only the owner may do. No database, no Next.js request APIs, so it can
// be imported anywhere on the server and in unit tests.

export const DASHBOARD_HOME = '/admin';
export const LOGIN_PATH = '/admin/login';

const MAX_NEXT_LENGTH = 512;
// Any origin would do: it is only there so that URL can parse a path, and so
// that a value which escapes to another origin is noticed.
const PARSE_BASE = 'http://dashboard.invalid';

/**
 * Validates the `next` value of the sign-in page (it arrives in the URL, so
 * anyone can write anything into it). Returns a path under /admin on this site
 * that is safe to hand to `redirect()`, or the dashboard home for everything
 * else: absolute URLs, `//host`, backslashes, control characters, paths that
 * climb out of /admin, and the sign-in page itself.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string') return DASHBOARD_HOME;
  if (value.length === 0 || value.length > MAX_NEXT_LENGTH) return DASHBOARD_HOME;
  if (!value.startsWith('/') || value.startsWith('//')) return DASHBOARD_HOME;
  // Browsers read "\" as "/" and drop tabs and line breaks inside a URL.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return DASHBOARD_HOME;

  let url: URL;
  try {
    url = new URL(value, PARSE_BASE);
  } catch {
    return DASHBOARD_HOME;
  }
  if (url.origin !== PARSE_BASE) return DASHBOARD_HOME;

  const { pathname } = url;
  if (pathname.includes('//')) return DASHBOARD_HOME;
  const insideDashboard = pathname === DASHBOARD_HOME || pathname.startsWith(`${DASHBOARD_HOME}/`);
  if (!insideDashboard) return DASHBOARD_HOME;
  if (pathname === LOGIN_PATH || pathname.startsWith(`${LOGIN_PATH}/`)) return DASHBOARD_HOME;
  return `${pathname}${url.search}`;
}

/** The sign-in address that returns to `next` afterwards (when `next` is acceptable). */
export function loginPath(next?: string | null): string {
  if (!next) return LOGIN_PATH;
  const target = safeNextPath(next);
  if (target === DASHBOARD_HOME) return LOGIN_PATH;
  return `${LOGIN_PATH}?next=${encodeURIComponent(target)}`;
}

export type AdminRole = 'owner' | 'manager';

export function isOwner(admin: { role: AdminRole }): boolean {
  return admin.role === 'owner';
}

/**
 * For server actions that only the owner may run: returns the sentence to show
 * a manager, or null when the action may go ahead.
 */
export function ownerOnlyProblem(admin: { role: AdminRole }): string | null {
  return isOwner(admin)
    ? null
    : 'Only the owner can do this. Ask the owner to sign in and make the change.';
}
