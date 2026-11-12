import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Env from '@/lib/env';

// The guards, the session cookie helpers and the request helpers are thin
// wrappers over next/headers and next/navigation, which only work inside a
// running Next.js request. Here those two modules are replaced by stand-ins, so
// the wiring of the wrappers is exercised against the real database: which
// cookie is set with which attributes, what is read back, where a redirect goes.

interface StoredCookie {
  value: string;
  options: Record<string, unknown>;
}

const request = vi.hoisted(() => ({
  cookies: new Map<string, { value: string; options: Record<string, unknown> }>(),
  headers: new Headers(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const cookie = request.cookies.get(name);
      return cookie ? { name, value: cookie.value } : undefined;
    },
    set: (name: string, value: string, options: Record<string, unknown>) => {
      request.cookies.set(name, { value, options });
    },
    delete: (name: string) => {
      request.cookies.delete(name);
    },
  }),
  headers: async () => request.headers,
}));

class RedirectSignal extends Error {
  constructor(readonly location: string) {
    super(`redirect to ${location}`);
  }
}

vi.mock('next/navigation', () => ({
  redirect: (location: string) => {
    throw new RedirectSignal(location);
  },
}));

// Production, so that the Secure attribute of the cookie is decided the way it
// is on a live site. Everything else in the module is the real thing.
vi.mock('@/lib/env', async (original) => ({
  ...(await original<typeof Env>()),
  isProduction: true,
}));

const { getAdmin, requireAdmin, requireOwner } = await import('@/lib/auth/guards');
const { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, endSession, readSessionToken, startSession } =
  await import('@/lib/auth/session');
const { verifySessionToken } = await import('@/lib/auth/token');
const { bumpSessionVersion, findAdminById } = await import('@/lib/auth/users');
const { requestContext, requestIpHash } = await import('@/lib/security/request');
const { clientIpHash } = await import('@/lib/security/ip');
const { db } = await import('@/lib/db');
const { closeDb, insertAdmin, resetData } = await import('./helpers');

function sessionCookie(): StoredCookie | undefined {
  return request.cookies.get(SESSION_COOKIE_NAME);
}

async function redirectOf(action: () => Promise<unknown>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.location;
    throw error;
  }
}

async function signedIn(overrides: Parameters<typeof insertAdmin>[0] = {}) {
  const inserted = await insertAdmin(overrides);
  const admin = await findAdminById(inserted.id);
  if (!admin) throw new Error('Test user is missing.');
  await startSession(admin);
  return admin;
}

beforeEach(async () => {
  await resetData();
  request.cookies.clear();
  request.headers = new Headers({ host: 'www.sirihomestay.in', 'x-forwarded-proto': 'https' });
});
afterAll(async () => {
  await resetData();
  await closeDb();
});

describe('startSession and endSession', () => {
  it('sets the sh_session cookie with a valid 12-hour token and the right attributes', async () => {
    const before = Date.now();
    const admin = await signedIn({ email: 'owner@example.com' });

    const cookie = sessionCookie();
    expect(SESSION_COOKIE_NAME).toBe('sh_session');
    expect(cookie?.options).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: true,
    });

    const claims = await verifySessionToken(cookie?.value);
    expect(claims).toMatchObject({ adminId: admin.id, sessionVersion: 1 });
    const expires = cookie?.options.expires;
    expect(expires).toBeInstanceOf(Date);
    expect(expires).toEqual(claims?.expiresAt);
    const lifetime = ((expires as Date).getTime() - before) / 1000;
    expect(lifetime).toBeGreaterThan(SESSION_TTL_SECONDS - 5);
    expect(lifetime).toBeLessThanOrEqual(SESSION_TTL_SECONDS + 5);

    expect(await readSessionToken()).toBe(cookie?.value);
  });

  it('marks the cookie Secure on a public host, and not for plain HTTP on this computer', async () => {
    const inserted = await insertAdmin();
    const admin = { id: inserted.id, sessionVersion: 1 };

    request.headers = new Headers({
      host: '127.0.0.1:3000',
      'x-forwarded-host': 'sirihomestay.in',
    });
    await startSession(admin);
    expect(sessionCookie()?.options.secure).toBe(true);

    request.headers = new Headers({ host: 'localhost:3200', 'x-forwarded-proto': 'http' });
    await startSession(admin);
    expect(sessionCookie()?.options.secure).toBe(false);

    request.headers = new Headers({ host: 'localhost:3200', 'x-forwarded-proto': 'https' });
    await startSession(admin);
    expect(sessionCookie()?.options.secure).toBe(true);

    request.headers = new Headers();
    await startSession(admin);
    expect(sessionCookie()?.options.secure).toBe(true);
  });

  it('removes the cookie on sign-out', async () => {
    await signedIn();
    expect(sessionCookie()).toBeDefined();
    await endSession();
    expect(sessionCookie()).toBeUndefined();
    expect(await readSessionToken()).toBeUndefined();
    expect(await getAdmin()).toBeNull();
  });
});

describe('getAdmin', () => {
  it('returns the signed-in user, read fresh from the database', async () => {
    const admin = await signedIn({ email: 'owner@example.com', displayName: 'Dilip' });
    expect(await getAdmin()).toMatchObject({
      id: admin.id,
      email: 'owner@example.com',
      displayName: 'Dilip',
    });

    await db()`update app.admin_users set display_name = 'Dilip Arya' where id = ${admin.id}`;
    expect((await getAdmin())?.displayName).toBe('Dilip Arya');
  });

  it('returns null without a cookie, and for a cookie that is not a token of ours', async () => {
    expect(await getAdmin()).toBeNull();
    request.cookies.set(SESSION_COOKIE_NAME, { value: 'not-a-token', options: {} });
    expect(await getAdmin()).toBeNull();
  });

  it('returns null once the user is deactivated or has signed out everywhere', async () => {
    const admin = await signedIn();
    expect(await getAdmin()).not.toBeNull();

    await bumpSessionVersion(admin.id, { actor: { kind: 'system', label: 'Test' } });
    expect(await getAdmin()).toBeNull();

    // A new session for the new version works again...
    const fresh = await findAdminById(admin.id);
    if (!fresh) throw new Error('Test user is missing.');
    await startSession(fresh);
    expect(await getAdmin()).toMatchObject({ id: admin.id, sessionVersion: 2 });

    // ...until the user is switched off.
    await db()`update app.admin_users set is_active = false where id = ${admin.id}`;
    expect(await getAdmin()).toBeNull();
  });
});

describe('requireAdmin and requireOwner', () => {
  it('returns the user when signed in', async () => {
    const admin = await signedIn({ role: 'manager' });
    expect(await requireAdmin('/admin/enquiries')).toMatchObject({ id: admin.id, role: 'manager' });
  });

  it('sends anyone else to the sign-in page, with a way back when one is given', async () => {
    expect(await redirectOf(() => requireAdmin())).toBe('/admin/login');
    expect(await redirectOf(() => requireAdmin('/admin/enquiries?status=new'))).toBe(
      '/admin/login?next=%2Fadmin%2Fenquiries%3Fstatus%3Dnew',
    );
    // A return address outside the dashboard is dropped, not passed on.
    expect(await redirectOf(() => requireAdmin('https://evil.example/admin'))).toBe('/admin/login');
    expect(await redirectOf(() => requireAdmin('/enquire'))).toBe('/admin/login');
  });

  it('sends a stale session to the sign-in page too', async () => {
    const admin = await signedIn();
    await bumpSessionVersion(admin.id, { actor: { kind: 'system', label: 'Test' } });
    expect(await redirectOf(() => requireAdmin('/admin/calendar'))).toBe(
      '/admin/login?next=%2Fadmin%2Fcalendar',
    );
  });

  it('lets only an owner past requireOwner', async () => {
    const owner = await signedIn({ email: 'owner@example.com', role: 'owner' });
    expect(await requireOwner('/admin/settings')).toMatchObject({ id: owner.id });

    await endSession();
    await signedIn({ email: 'manager@example.com', role: 'manager' });
    expect(await redirectOf(() => requireOwner('/admin/settings'))).toBe('/admin');

    await endSession();
    expect(await redirectOf(() => requireOwner('/admin/settings'))).toBe(
      '/admin/login?next=%2Fadmin%2Fsettings',
    );
  });
});

describe('requestIpHash and requestContext', () => {
  it('hash the address from the request headers and cut the user agent', async () => {
    request.headers = new Headers({
      'x-forwarded-for': '203.0.113.7, 10.0.0.2',
      'user-agent': `  Mozilla/5.0 ${'x'.repeat(600)}`,
    });
    const expected = clientIpHash(new Headers({ 'x-forwarded-for': '203.0.113.7' }));

    expect(await requestIpHash()).toBe(expected);
    const context = await requestContext();
    expect(context.ipHash).toBe(expected);
    expect(context.userAgent).toHaveLength(400);
    expect(context.userAgent?.startsWith('Mozilla/5.0 xxx')).toBe(true);
    expect(JSON.stringify(context)).not.toContain('203.0.113.7');
  });

  it('give null for what the request does not carry', async () => {
    request.headers = new Headers();
    expect(await requestIpHash()).toBeNull();
    expect(await requestContext()).toEqual({ ipHash: null, userAgent: null });
  });
});
