import 'server-only';
import { randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { sessionSecret } from '@/lib/env';

// The confirmation that survives a redirect ("Booking SR-4M8T2X was created")
// travels in a cookie for a few seconds. The cookie holds a signed token, so
// the dashboard only ever shows a sentence that this server wrote: a cookie
// planted by anything else fails the signature check and is ignored.
//
// Nothing here touches next/headers, so the unit tests can import it. The
// cookie itself is read and written in ./flash.

export type FlashTone = 'success' | 'info' | 'warning';

export interface Flash {
  /** Random per message: how the browser says "this one has been shown". */
  id: string;
  tone: FlashTone;
  message: string;
}

export interface FlashTokenOptions {
  /** Defaults to SESSION_SECRET. Tests pass their own. */
  secret?: string;
  /** Defaults to the current time. Tests pass their own. */
  now?: Date;
}

/** Long enough for a slow phone to follow the redirect, short enough to be gone by the next page. */
export const FLASH_TTL_SECONDS = 30;
export const MAX_FLASH_LENGTH = 300;

const ISSUER = 'siri-homestay';
// Not the audience of a session token: neither kind of token can pass for the other.
const AUDIENCE = 'siri-homestay-dashboard-flash';
const ALGORITHM = 'HS256';
const TONES: readonly FlashTone[] = ['success', 'info', 'warning'];
const ID_PATTERN = /^[0-9a-f-]{36}$/;

function key(secret: string | undefined): Uint8Array {
  return new TextEncoder().encode(secret ?? sessionSecret());
}

/** One line of plain text: no line breaks or control characters, at most 300 characters. */
export function cleanFlashMessage(message: string): string {
  return message
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FLASH_LENGTH);
}

export async function createFlashToken(
  flash: { message: string; tone?: FlashTone },
  options: FlashTokenOptions = {},
): Promise<{ token: string; flash: Flash }> {
  const message = cleanFlashMessage(flash.message);
  if (!message) throw new Error('createFlashToken: the message is empty.');
  const tone: FlashTone = flash.tone ?? 'success';
  if (!TONES.includes(tone)) throw new Error('createFlashToken: unknown tone.');
  const id = randomUUID();
  const issuedAt = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const token = await new SignJWT({ m: message, t: tone })
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setJti(id)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + FLASH_TTL_SECONDS)
    .sign(key(options.secret));
  return { token, flash: { id, tone, message } };
}

/**
 * The message inside a valid token, or null for anything else: missing,
 * malformed, altered, signed by someone else, expired, or of the wrong shape.
 * Never throws for a bad token.
 */
export async function verifyFlashToken(
  token: string | null | undefined,
  options: FlashTokenOptions = {},
): Promise<Flash | null> {
  if (!token || token.length > 2048) return null;
  try {
    const { payload } = await jwtVerify(token, key(options.secret), {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['jti', 'iat', 'exp'],
      currentDate: options.now,
    });
    const { jti, m, t } = payload;
    if (typeof jti !== 'string' || !ID_PATTERN.test(jti)) return null;
    if (typeof m !== 'string' || m === '' || m.length > MAX_FLASH_LENGTH) return null;
    const tone = TONES.find((candidate) => candidate === t);
    if (!tone) return null;
    return { id: jti, tone, message: m };
  } catch {
    return null;
  }
}
