import { SignJWT, UnsecuredJWT, base64url } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSessionToken,
  sessionCookieOptions,
  sessionCookieSecure,
  verifySessionToken,
} from '@/lib/auth/token';

const ADMIN_ID = '3f2c1d7e-8a4b-4c6d-9e0f-1a2b3c4d5e6f';
const SECRET = 'unit-test-secret-that-is-long-enough-0123456789';
const NOW = new Date('2027-03-01T10:00:00.000Z');

function later(seconds: number): Date {
  return new Date(NOW.getTime() + seconds * 1000);
}

describe('session token', () => {
  it('signs and verifies a session', async () => {
    const { token, expiresAt } = await createSessionToken(
      { adminId: ADMIN_ID, sessionVersion: 3 },
      { secret: SECRET, now: NOW },
    );
    expect(token.split('.')).toHaveLength(3);
    expect(expiresAt).toEqual(later(SESSION_TTL_SECONDS));

    const claims = await verifySessionToken(token, { secret: SECRET, now: later(60) });
    expect(claims).toEqual({
      adminId: ADMIN_ID,
      sessionVersion: 3,
      issuedAt: NOW,
      expiresAt: later(SESSION_TTL_SECONDS),
    });
  });

  it('lasts twelve hours and no longer', async () => {
    expect(SESSION_TTL_SECONDS).toBe(12 * 60 * 60);
    const { token } = await createSessionToken(
      { adminId: ADMIN_ID, sessionVersion: 1 },
      { secret: SECRET, now: NOW },
    );
    const options = { secret: SECRET };
    expect(
      await verifySessionToken(token, { ...options, now: later(SESSION_TTL_SECONDS - 1) }),
    ).not.toBeNull();
    expect(
      await verifySessionToken(token, { ...options, now: later(SESSION_TTL_SECONDS) }),
    ).toBeNull();
    expect(
      await verifySessionToken(token, { ...options, now: later(SESSION_TTL_SECONDS + 3600) }),
    ).toBeNull();
  });

  it('carries only the user id and the session version', async () => {
    const { token } = await createSessionToken(
      { adminId: ADMIN_ID, sessionVersion: 7 },
      { secret: SECRET, now: NOW },
    );
    const payload: unknown = JSON.parse(
      new TextDecoder().decode(base64url.decode(token.split('.')[1] ?? '')),
    );
    expect(payload).toEqual({
      sub: ADMIN_ID,
      sv: 7,
      iss: 'siri-homestay',
      aud: 'siri-homestay-dashboard',
      iat: Math.floor(NOW.getTime() / 1000),
      exp: Math.floor(NOW.getTime() / 1000) + SESSION_TTL_SECONDS,
    });
  });

  it('rejects a token signed with another secret', async () => {
    const { token } = await createSessionToken(
      { adminId: ADMIN_ID, sessionVersion: 1 },
      { secret: SECRET, now: NOW },
    );
    expect(
      await verifySessionToken(token, { secret: `${SECRET}-different`, now: later(1) }),
    ).toBeNull();
  });

  it('rejects a token whose payload or signature was altered', async () => {
    const { token } = await createSessionToken(
      { adminId: ADMIN_ID, sessionVersion: 1 },
      { secret: SECRET, now: NOW },
    );
    const [header = '', payload = '', signature = ''] = token.split('.');
    const options = { secret: SECRET, now: later(1) };

    // Same header and signature, payload rewritten to claim a higher version.
    const forgedPayload = base64url.encode(
      JSON.stringify({
        ...(JSON.parse(new TextDecoder().decode(base64url.decode(payload))) as object),
        sv: 2,
      }),
    );
    expect(await verifySessionToken(`${header}.${forgedPayload}.${signature}`, options)).toBeNull();

    const lastCharacter = signature.slice(-1) === 'A' ? 'B' : 'A';
    const brokenSignature = `${signature.slice(0, -1)}${lastCharacter}`;
    expect(await verifySessionToken(`${header}.${payload}.${brokenSignature}`, options)).toBeNull();
    expect(await verifySessionToken(`${header}.${payload}.`, options)).toBeNull();
  });

  it('rejects an unsigned token and a token for another purpose', async () => {
    const options = { secret: SECRET, now: later(1) };
    const seconds = Math.floor(NOW.getTime() / 1000);

    const unsigned = new UnsecuredJWT({ sv: 1 })
      .setSubject(ADMIN_ID)
      .setIssuer('siri-homestay')
      .setAudience('siri-homestay-dashboard')
      .setIssuedAt(seconds)
      .setExpirationTime(seconds + 600)
      .encode();
    expect(await verifySessionToken(unsigned, options)).toBeNull();

    const key = new TextEncoder().encode(SECRET);
    const sign = (claims: Record<string, unknown>, audience: string, subject: string) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(subject)
        .setIssuer('siri-homestay')
        .setAudience(audience)
        .setIssuedAt(seconds)
        .setExpirationTime(seconds + 600)
        .sign(key);

    expect(
      await verifySessionToken(await sign({ sv: 1 }, 'something-else', ADMIN_ID), options),
    ).toBeNull();
    expect(
      await verifySessionToken(await sign({}, 'siri-homestay-dashboard', ADMIN_ID), options),
    ).toBeNull();
    expect(
      await verifySessionToken(
        await sign({ sv: '1' }, 'siri-homestay-dashboard', ADMIN_ID),
        options,
      ),
    ).toBeNull();
    expect(
      await verifySessionToken(
        await sign({ sv: 1 }, 'siri-homestay-dashboard', 'not-an-id'),
        options,
      ),
    ).toBeNull();
    // The same helper with the right claims is accepted, so the rejections above are about the claims.
    expect(
      await verifySessionToken(await sign({ sv: 1 }, 'siri-homestay-dashboard', ADMIN_ID), options),
    ).not.toBeNull();
  });

  it.each([
    ['no token', undefined],
    ['null', null],
    ['an empty string', ''],
    ['text that is not a token', 'not-a-token'],
    ['three parts that are not a token', 'a.b.c'],
    ['a very long value', 'x'.repeat(5000)],
  ])('returns null for %s', async (_label, token) => {
    expect(await verifySessionToken(token, { secret: SECRET })).toBeNull();
  });

  it('uses SESSION_SECRET when no secret is passed', async () => {
    const { token } = await createSessionToken({ adminId: ADMIN_ID, sessionVersion: 1 });
    expect(await verifySessionToken(token)).not.toBeNull();
    expect(await verifySessionToken(token, { secret: SECRET })).toBeNull();
  });

  it('refuses to sign nonsense', async () => {
    await expect(createSessionToken({ adminId: 'nobody', sessionVersion: 1 })).rejects.toThrow();
    await expect(createSessionToken({ adminId: ADMIN_ID, sessionVersion: 0 })).rejects.toThrow();
  });
});

describe('session cookie', () => {
  it('is named sh_session and is HttpOnly, SameSite=Lax, Path=/', () => {
    expect(SESSION_COOKIE_NAME).toBe('sh_session');
    const expires = later(SESSION_TTL_SECONDS);
    expect(sessionCookieOptions(expires, true)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
      expires,
    });
  });

  it('is Secure in production', () => {
    const production = true;
    expect(
      sessionCookieSecure({ production, host: 'sirihomestay.in', forwardedProto: 'https' }),
    ).toBe(true);
    // A public host is Secure even when the proxy forgot to say the request was HTTPS.
    expect(
      sessionCookieSecure({ production, host: 'sirihomestay.in', forwardedProto: 'http' }),
    ).toBe(true);
    expect(sessionCookieSecure({ production, host: 'sirihomestay.in', forwardedProto: null })).toBe(
      true,
    );
    expect(sessionCookieSecure({ production, host: null, forwardedProto: null })).toBe(true);
    expect(
      sessionCookieSecure({ production, host: 'localhost:3000', forwardedProto: 'https' }),
    ).toBe(true);
  });

  it('is not Secure for a production build opened over plain HTTP on this computer or the LAN', () => {
    const production = true;
    for (const host of [
      'localhost:3000',
      '127.0.0.1:3200',
      '[::1]:3000',
      '192.168.1.20:3000',
      '10.0.0.5',
      'my-pc.local:3000',
    ]) {
      expect(sessionCookieSecure({ production, host, forwardedProto: 'http' })).toBe(false);
    }
    // Hosts that only look local are not.
    for (const host of [
      'localhost.example.com',
      '192.168.1.20.example.com',
      '172.32.0.1',
      '11.0.0.1',
    ]) {
      expect(sessionCookieSecure({ production, host, forwardedProto: 'http' })).toBe(true);
    }
  });

  it('is not Secure in development', () => {
    expect(
      sessionCookieSecure({ production: false, host: 'localhost:3000', forwardedProto: 'http' }),
    ).toBe(false);
  });
});
