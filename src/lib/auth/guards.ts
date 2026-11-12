import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { DASHBOARD_HOME, isOwner, loginPath } from './access';
import { readSessionToken } from './session';
import { resolveAdminFromToken } from './session-check';
import type { AdminUser } from './users';

// The gate in front of the dashboard. Every page under /admin, every server
// action and every query the dashboard runs calls requireAdmin() itself: the
// redirect in src/proxy.ts only looks for a cookie, and a layout does not
// protect the pages below it.
//
// requireAdmin() and requireOwner() redirect by throwing. Never call them
// inside try/catch.

/**
 * The signed-in dashboard user, or null. Null covers every way of not being
 * signed in: no cookie, a bad or expired token, a user who was deactivated, and
 * a session that was ended from elsewhere (session_version moved on).
 *
 * The user is read from the database on every request. Within one page render
 * React's cache() makes repeated calls share that one read; in server actions
 * and route handlers each call reads again.
 */
export const getAdmin = cache(async (): Promise<AdminUser | null> => {
  return resolveAdminFromToken(await readSessionToken());
});

/**
 * The signed-in dashboard user. Anyone else is sent to the sign-in page.
 *
 * Pass the page's own path as `returnTo` so that signing in brings the person
 * back: `await requireAdmin('/admin/enquiries')`. Only paths under /admin are
 * honoured.
 */
export async function requireAdmin(returnTo?: string): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) redirect(loginPath(returnTo));
  return admin;
}

/**
 * For pages only the owner may open. A manager is sent to the dashboard home;
 * someone who is not signed in goes to the sign-in page.
 *
 * In a server action prefer `requireAdmin()` followed by `ownerOnlyProblem(admin)`
 * from ./access, which gives a sentence to show instead of a redirect.
 */
export async function requireOwner(returnTo?: string): Promise<AdminUser> {
  const admin = await requireAdmin(returnTo);
  if (!isOwner(admin)) redirect(DASHBOARD_HOME);
  return admin;
}
