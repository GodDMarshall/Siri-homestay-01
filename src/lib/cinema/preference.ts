// The visitor's own "Reduce motion" choice. It lives in a cookie rather than in localStorage so the
// server can read it too: the root layout renders `data-motion="still"` on <html> for a returning
// visitor, and the page never flashes its animated layout first. This module has no browser or
// server dependency and may be imported from either side.

/** Cookie holding the choice. Present with value `reduce`, or absent. */
export const MOTION_COOKIE = 'sh_motion';
export const MOTION_COOKIE_REDUCE = 'reduce';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** True when a cookie value (as read by `cookies().get(MOTION_COOKIE)?.value`) means "reduce". */
export function isReduceCookieValue(value: string | null | undefined): boolean {
  return value === MOTION_COOKIE_REDUCE;
}

/**
 * The `data-motion` attribute the root layout should render on <html>: `'still'` when the visitor
 * saved "Reduce motion", otherwise `undefined` (the attribute is then set on the client once the
 * tier is known).
 */
export function htmlMotionAttribute(cookieValue: string | null | undefined): 'still' | undefined {
  return isReduceCookieValue(cookieValue) ? 'still' : undefined;
}

/** Reads the choice from a `document.cookie` string. */
export function readSavedReduce(documentCookie: string): boolean {
  for (const part of documentCookie.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === MOTION_COOKIE) {
      return isReduceCookieValue(part.slice(separator + 1).trim());
    }
  }
  return false;
}

/** The string to assign to `document.cookie` to save or clear the choice. */
export function motionCookieString(reduce: boolean, secure: boolean): string {
  const attributes = ['Path=/', 'SameSite=Lax', ...(secure ? ['Secure'] : [])];
  return reduce
    ? [
        `${MOTION_COOKIE}=${MOTION_COOKIE_REDUCE}`,
        `Max-Age=${ONE_YEAR_SECONDS}`,
        ...attributes,
      ].join('; ')
    : [`${MOTION_COOKIE}=`, 'Max-Age=0', ...attributes].join('; ');
}
