import 'server-only';
import { SignJWT, jwtVerify } from 'jose';
import { sessionSecret } from '@/lib/env';

// The dashboard session is a signed token in a cookie (stateless: nothing is
// stored per session). It carries the admin id and the user's session_version;
// the database is still read on every request (see session-check.ts), so a
// token is only ever proof of who signed in, never of what they may do now.
//
// Nothing here touches next/headers, so the unit tests can import it. The
// cookie helpers that do are in session.ts.

export const SESSION_COOKIE_NAME = 'sh_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

const ISSUER = 'siri-homestay';
const AUDIENCE = 'siri-homestay-dashboard';
const ALGORITHM = 'HS256';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SessionClaims {
  adminId: string;
  /** `admin_users.session_version` at the moment of signing in. */
  sessionVersion: number;
  issuedAt: Date;
  expiresAt: Date;
}

export interface TokenOptions {
  /** Defaults to SESSION_SECRET. Tests pass their own. */
  secret?: string;
  /** Defaults to the current time. Tests pass their own. */
  now?: Date;
}

function key(secret: string | undefined): Uint8Array {
  return new TextEncoder().encode(secret ?? sessionSecret());
}

export async function createSessionToken(
  session: { adminId: string; sessionVersion: number },
  options: TokenOptions & { ttlSeconds?: number } = {},
): Promise<{ token: string; expiresAt: Date }> {
  if (!UUID.test(session.adminId)) {
    throw new Error('createSessionToken: adminId must be the id of an admin user.');
  }
  if (!Number.isInteger(session.sessionVersion) || session.sessionVersion < 1) {
    throw new Error('createSessionToken: sessionVersion must be a positive whole number.');
  }
  const issuedAtSeconds = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const expiresAtSeconds = issuedAtSeconds + (options.ttlSeconds ?? SESSION_TTL_SECONDS);
  const token = await new SignJWT({ sv: session.sessionVersion })
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setSubject(session.adminId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAtSeconds)
    .setExpirationTime(expiresAtSeconds)
    .sign(key(options.secret));
  return { token, expiresAt: new Date(expiresAtSeconds * 1000) };
}

/**
 * The claims of a valid token, or null for anything else: missing, malformed,
 * signed with another secret or algorithm, altered, expired, or carrying claims
 * of the wrong shape. It never throws for a bad token.
 */
export async function verifySessionToken(
  token: string | null | undefined,
  options: TokenOptions = {},
): Promise<SessionClaims | null> {
  if (!token || token.length > 2048) return null;
  const secretKey = key(options.secret);
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['sub', 'iat', 'exp'],
      currentDate: options.now,
    });
    const { sub, sv, iat, exp } = payload;
    if (typeof sub !== 'string' || !UUID.test(sub)) return null;
    if (typeof sv !== 'number' || !Number.isInteger(sv) || sv < 1) return null;
    if (typeof iat !== 'number' || typeof exp !== 'number') return null;
    return {
      adminId: sub.toLowerCase(),
      sessionVersion: sv,
      issuedAt: new Date(iat * 1000),
      expiresAt: new Date(exp * 1000),
    };
  } catch {
    return null;
  }
}

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: '/';
  expires: Date;
}

export function sessionCookieOptions(expiresAt: Date, secure: boolean): SessionCookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure, path: '/', expires: expiresAt };
}

function hostnameOf(host: string): string {
  const value = host.trim().toLowerCase();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end > 0 ? value.slice(1, end) : value;
  }
  const colons = value.split(':').length - 1;
  // One colon separates a port; more than one is a bare IPv6 address.
  return colons === 1 ? value.slice(0, value.indexOf(':')) : value;
}

function isThisComputerOrLan(hostname: string): boolean {
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return true;
  }
  if (hostname === '::1') return true;
  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!octets) return false;
  const first = Number(octets[1]);
  const second = Number(octets[2]);
  return (
    first === 127 ||
    first === 10 ||
    (first === 192 && second === 168) ||
    (first === 172 && second >= 16 && second <= 31)
  );
}

/**
 * Whether the session cookie gets the `Secure` attribute.
 *
 * In production it always does, with one exception: a production build opened
 * over plain HTTP on this computer or the local network (`npm run start:local`,
 * a phone on the same Wi-Fi). Browsers other than Chromium and Firefox refuse a
 * Secure cookie there, and the person could never sign in. A public host name
 * never qualifies for the exception, whatever the forwarded protocol says.
 */
export function sessionCookieSecure(request: {
  production: boolean;
  host: string | null;
  forwardedProto: string | null;
}): boolean {
  if (!request.production) return false;
  const proto = request.forwardedProto?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  if (!request.host) return true;
  return !isThisComputerOrLan(hostnameOf(request.host));
}
