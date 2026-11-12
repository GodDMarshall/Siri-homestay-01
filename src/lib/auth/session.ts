import 'server-only';
import { cookies, headers } from 'next/headers';
import { isProduction } from '@/lib/env';
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  sessionCookieOptions,
  sessionCookieSecure,
} from './token';

// The session cookie. Thin wrappers over next/headers: the token logic is in
// ./token and the database check in ./session-check, where the tests are.
//
// Cookies can be written only in a Server Action or a Route Handler, never while
// a page renders, so startSession() and endSession() belong in actions.

export { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from './token';
export type { SessionClaims } from './token';

/**
 * Signs the person in on this browser: issues a 12-hour token for the user and
 * stores it in the `sh_session` cookie (HttpOnly, SameSite=Lax, Path=/, Secure
 * in production). Call it after `authenticate()` succeeds, and again after a
 * change that raised the user's session_version if they should stay signed in.
 */
export async function startSession(admin: { id: string; sessionVersion: number }): Promise<void> {
  const { token, expiresAt } = await createSessionToken({
    adminId: admin.id,
    sessionVersion: admin.sessionVersion,
  });
  const requestHeaders = await headers();
  const secure = sessionCookieSecure({
    production: isProduction,
    host: requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'),
    forwardedProto: requestHeaders.get('x-forwarded-proto'),
  });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt, secure));
}

/** Signs this browser out by removing the cookie. Other devices are not affected. */
export async function endSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * The raw token from the cookie, if the browser sent one. It proves nothing by
 * itself: use `getAdmin()` or `requireAdmin()` from ./guards to decide whether
 * someone may see or do something.
 */
export async function readSessionToken(): Promise<string | undefined> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}
