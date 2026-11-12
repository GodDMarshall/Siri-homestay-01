import 'server-only';
import { cookies, headers } from 'next/headers';
import { sessionCookieSecure } from '@/lib/auth/token';
import { isProduction } from '@/lib/env';
import {
  FLASH_TTL_SECONDS,
  createFlashToken,
  verifyFlashToken,
  type Flash,
  type FlashTone,
} from './flash-token';

// A confirmation that survives a redirect.
//
//   1. An action calls setFlash('Booking SR-4M8T2X was created.') and redirects
//      (through `adminAction` this is `return savedAndGo(path, message)`).
//   2. The next page that renders reads the cookie and shows the message
//      (`PageHeader` does this by itself; see FlashMessage).
//   3. Once it has been seen, the browser notes the message's id in a second
//      cookie, and the server stops showing that message. A page cannot remove a
//      cookie while it renders, so this note is how "shown once" is kept.
//
// The message cookie is HttpOnly and holds a signed token that expires by
// itself after 30 seconds. The second cookie holds only the random id.

export const FLASH_COOKIE = 'sh_flash';
/** Written by the browser (flash-announcer.tsx): the id of the message it has shown. */
export const FLASH_SEEN_COOKIE = 'sh_flash_seen';
/** Both cookies are sent to the dashboard only. */
export const FLASH_COOKIE_PATH = '/admin';

export type { Flash, FlashTone };

/**
 * Stores a one-line confirmation for the next page. Call it in a Server Action
 * just before `redirect()`. Plain text only; it is shown as it is.
 */
export async function setFlash(message: string, tone: FlashTone = 'success'): Promise<void> {
  const { token } = await createFlashToken({ message, tone });
  const requestHeaders = await headers();
  const secure = sessionCookieSecure({
    production: isProduction,
    host: requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host'),
    forwardedProto: requestHeaders.get('x-forwarded-proto'),
  });
  const cookieStore = await cookies();
  cookieStore.set(FLASH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: FLASH_COOKIE_PATH,
    maxAge: FLASH_TTL_SECONDS,
  });
}

/**
 * The confirmation waiting to be shown, or null: no cookie, a token that is
 * not ours or has expired, or a message this browser has already shown.
 * Safe to call while a page renders.
 */
export async function readFlash(): Promise<Flash | null> {
  const cookieStore = await cookies();
  const flash = await verifyFlashToken(cookieStore.get(FLASH_COOKIE)?.value);
  if (!flash) return null;
  if (cookieStore.get(FLASH_SEEN_COOKIE)?.value === flash.id) return null;
  return flash;
}

/**
 * Removes a confirmation that was never shown, so that it cannot turn up beside
 * the result of the next action. Server Actions and Route Handlers only.
 */
export async function clearFlash(): Promise<void> {
  const cookieStore = await cookies();
  if (!cookieStore.has(FLASH_COOKIE)) return;
  cookieStore.set(FLASH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: FLASH_COOKIE_PATH,
    maxAge: 0,
  });
}
