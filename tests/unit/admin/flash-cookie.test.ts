import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Env from '@/lib/env';

// The cookie side of the message that survives a redirect, with stand-ins for
// next/headers: which cookie is set with which attributes, when a message is
// shown, and when it is not shown again.

interface StoredCookie {
  value: string;
  options: Record<string, unknown>;
}

const request = vi.hoisted(() => ({
  cookies: new Map<string, { value: string; options: Record<string, unknown> }>(),
  headers: new Headers(),
  production: false,
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const cookie = request.cookies.get(name);
      return cookie ? { name, value: cookie.value } : undefined;
    },
    has: (name: string) => request.cookies.has(name),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      if (options.maxAge === 0) request.cookies.delete(name);
      else request.cookies.set(name, { value, options });
    },
  }),
  headers: async () => request.headers,
}));

vi.mock('@/lib/env', async (original) => ({
  ...(await original<typeof Env>()),
  get isProduction() {
    return request.production;
  },
  sessionSecret: () => 'unit-test-secret-for-flash-cookies-0123456789',
}));

const { FLASH_COOKIE, FLASH_COOKIE_PATH, FLASH_SEEN_COOKIE, clearFlash, readFlash, setFlash } =
  await import('@/lib/admin/flash');

function flashCookie(): StoredCookie | undefined {
  return request.cookies.get(FLASH_COOKIE);
}

beforeEach(() => {
  request.cookies.clear();
  request.headers = new Headers({ host: 'www.sirihomestay.example' });
  request.production = false;
});

describe('the flash cookie', () => {
  it('is short-lived, HttpOnly and sent to the dashboard only', async () => {
    await setFlash('Booking SR-4M8T2X was created.');
    const cookie = flashCookie();
    expect(cookie?.options).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/admin',
      maxAge: 30,
    });
    expect(FLASH_COOKIE_PATH).toBe('/admin');
    // The sentence is inside a signed token, not written into the cookie as it is.
    expect(cookie?.value).not.toContain('Booking');
    expect(cookie?.value.split('.')).toHaveLength(3);
  });

  it('is Secure on a live site', async () => {
    request.production = true;
    await setFlash('Saved.');
    expect(flashCookie()?.options.secure).toBe(true);
  });

  it('is read back once set, with its tone', async () => {
    expect(await readFlash()).toBeNull();
    await setFlash('Dates blocked.', 'info');
    const flash = await readFlash();
    expect(flash).toMatchObject({ message: 'Dates blocked.', tone: 'info' });
    expect(flash?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('is not shown again once the browser has noted it as seen', async () => {
    await setFlash('Saved.');
    const flash = await readFlash();
    request.cookies.set(FLASH_SEEN_COOKIE, { value: flash?.id ?? '', options: {} });
    expect(await readFlash()).toBeNull();

    // A later message has another id: the old note does not hide it.
    await setFlash('Saved again.');
    expect((await readFlash())?.message).toBe('Saved again.');
  });

  it('ignores a cookie this server did not write', async () => {
    request.cookies.set(FLASH_COOKIE, { value: 'Your account is locked, call 0000', options: {} });
    expect(await readFlash()).toBeNull();
    request.cookies.set(FLASH_COOKIE, { value: 'a.b.c', options: {} });
    expect(await readFlash()).toBeNull();
  });

  it('can be cleared by the next action, and clearing nothing writes nothing', async () => {
    const before = request.cookies.size;
    await clearFlash();
    expect(request.cookies.size).toBe(before);

    await setFlash('Saved.');
    await clearFlash();
    expect(flashCookie()).toBeUndefined();
    expect(await readFlash()).toBeNull();
  });
});
