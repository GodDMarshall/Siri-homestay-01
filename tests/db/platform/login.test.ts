import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { MAX_FAILED_LOGINS, authenticate, recordSignOut, type LoginResult } from '@/lib/auth/login';
import { resolveAdminFromToken } from '@/lib/auth/session-check';
import { createSessionToken } from '@/lib/auth/token';
import { bumpSessionVersion, findAdminById } from '@/lib/auth/users';
import {
  TEST_PASSWORD,
  auditEntries,
  closeDb,
  fakeIpHash,
  insertAdmin,
  resetData,
} from './helpers';

const EMAIL = 'owner@example.com';
const IP = fakeIpHash(1);
// Inside one 15-minute throttle window, with room on both sides.
const NOW = new Date('2027-03-01T10:05:00.000Z');
const WINDOW_END = new Date('2027-03-01T10:15:00.000Z');
const plus = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

beforeEach(resetData);
afterAll(async () => {
  await resetData();
  await closeDb();
});

async function userRow(email: string) {
  const rows = await db()<
    {
      failed_login_count: number;
      locked_until: Date | null;
      last_login_at: Date | null;
      password_hash: string;
    }[]
  >`select failed_login_count, locked_until, last_login_at, password_hash from app.admin_users where email = ${email}`;
  return rows[0];
}

async function failTimes(times: number, email: string, ipSeed = 1): Promise<LoginResult[]> {
  const results: LoginResult[] = [];
  for (let attempt = 0; attempt < times; attempt += 1) {
    results.push(await authenticate(email, 'not the password', fakeIpHash(ipSeed), plus(attempt)));
  }
  return results;
}

describe('authenticate', () => {
  it('signs in with the right email and password', async () => {
    const admin = await insertAdmin({ email: EMAIL, displayName: 'Dilip' });
    const result = await authenticate(EMAIL, TEST_PASSWORD, IP, NOW);

    expect(result).toMatchObject({
      ok: true,
      admin: {
        id: admin.id,
        email: EMAIL,
        displayName: 'Dilip',
        role: 'owner',
        isActive: true,
        sessionVersion: 1,
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: NOW,
      },
    });
    // The result never carries the hash.
    expect(JSON.stringify(result)).not.toMatch(/scrypt|password/i);
    expect((await userRow(EMAIL))?.last_login_at).toEqual(NOW);
    expect(await auditEntries()).toEqual([
      {
        action: 'auth.login',
        actor_admin_id: admin.id,
        actor_label: 'Dilip',
        entity_type: 'admin_user',
        entity_id: admin.id,
        summary: 'Dilip signed in.',
        ip_hash: IP,
      },
    ]);
  });

  it('finds the account whatever the case and spacing of the email', async () => {
    await insertAdmin({ email: EMAIL });
    expect(await authenticate('  Owner@Example.COM ', TEST_PASSWORD, IP, NOW)).toMatchObject({
      ok: true,
    });
  });

  it('refuses a wrong password with the generic message and records it', async () => {
    const admin = await insertAdmin({ email: EMAIL });
    const result = await authenticate(EMAIL, 'not the password', IP, NOW);

    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'That email and password do not match. Check both and try again.',
    });
    expect(await userRow(EMAIL)).toMatchObject({
      failed_login_count: 1,
      locked_until: null,
      last_login_at: null,
    });
    expect(await auditEntries()).toEqual([
      {
        action: 'auth.login_failed',
        actor_admin_id: null,
        actor_label: 'Sign-in page',
        entity_type: 'admin_user',
        entity_id: admin.id,
        summary: `Failed sign-in for ${EMAIL}: wrong password.`,
        ip_hash: IP,
      },
    ]);
  });

  it('answers an unknown email exactly as it answers a wrong password', async () => {
    await insertAdmin({ email: EMAIL });
    const wrongPassword = await authenticate(EMAIL, 'not the password', fakeIpHash(2), NOW);
    const unknownEmail = await authenticate(
      'nobody@example.com',
      'not the password',
      fakeIpHash(3),
      NOW,
    );

    expect(unknownEmail).toEqual(wrongPassword);
    const entries = await auditEntries();
    expect(entries[1]).toMatchObject({
      action: 'auth.login_failed',
      entity_id: null,
      summary: 'Failed sign-in: no dashboard user has the email that was entered.',
    });
    // The email typed for an account that does not exist is not written anywhere.
    expect(JSON.stringify(entries)).not.toContain('nobody@example.com');
    const hits = await db()<{ key_hash: string }[]>`select key_hash from app.rate_limit_hits`;
    expect(JSON.stringify(hits)).not.toMatch(/nobody|example\.com/);
  });

  it('spends about as long on an unknown email as on a wrong password', async () => {
    await insertAdmin({ email: EMAIL });
    // Warm up: the first call for an unknown email also prepares the stand-in hash.
    await authenticate('warm-up@example.com', 'x'.repeat(12), fakeIpHash(9), NOW);

    // The quickest of three runs each: one slow run on a busy machine does not decide it.
    const quickest = async (email: string, seed: number) => {
      let best = Number.POSITIVE_INFINITY;
      for (let run = 0; run < 3; run += 1) {
        const started = performance.now();
        await authenticate(email, 'not the password', fakeIpHash(seed), NOW);
        best = Math.min(best, performance.now() - started);
      }
      return best;
    };
    const known = await quickest(EMAIL, 10);
    const unknown = await quickest('nobody@example.com', 11);
    // Both ran one full password hash; a lookup that skipped it would be many times faster.
    expect(unknown).toBeGreaterThan(known / 3);
    expect(known).toBeGreaterThan(unknown / 3);
    expect(Math.min(known, unknown)).toBeGreaterThan(40);
  });

  it('answers empty input at once, without counting it', async () => {
    await insertAdmin({ email: EMAIL });
    for (const [email, password] of [
      ['', TEST_PASSWORD],
      [EMAIL, ''],
      ['   ', ''],
      [`${'a'.repeat(300)}@example.com`, TEST_PASSWORD],
    ]) {
      expect(await authenticate(email ?? '', password ?? '', IP, NOW)).toMatchObject({
        ok: false,
        reason: 'invalid',
      });
    }
    expect(await auditEntries()).toEqual([]);
    expect(await userRow(EMAIL)).toMatchObject({ failed_login_count: 0 });
  });

  it('locks the account after repeated failures, even for the right password', async () => {
    const admin = await insertAdmin({ email: EMAIL });
    const failures = await failTimes(MAX_FAILED_LOGINS, EMAIL);
    expect(failures.every((result) => !result.ok && result.reason === 'invalid')).toBe(true);
    expect(await userRow(EMAIL)).toMatchObject({
      failed_login_count: MAX_FAILED_LOGINS,
      locked_until: WINDOW_END,
    });

    const locked = await authenticate(EMAIL, TEST_PASSWORD, IP, plus(30));
    expect(locked).toEqual({
      ok: false,
      reason: 'throttled',
      message: 'Too many sign-in attempts. Please wait 10 minutes and try again.',
      retryAfterSeconds: 570,
    });
    // Also from another address: the lock is on the account.
    expect(await authenticate(EMAIL, TEST_PASSWORD, fakeIpHash(77), plus(31))).toMatchObject({
      ok: false,
      reason: 'throttled',
    });

    const actions = (await auditEntries()).map((entry) => entry.action);
    expect(actions).toEqual([
      ...Array.from({ length: MAX_FAILED_LOGINS }, () => 'auth.login_failed'),
      'auth.lockout',
    ]);
    const lockout = (await auditEntries()).at(-1);
    expect(lockout).toMatchObject({ actor_label: 'Sign-in protection', entity_id: admin.id });
    expect(lockout?.summary).toContain(
      `Sign-in for ${EMAIL} is paused until 2027-03-01T10:15:00.000Z after 5 failed attempts.`,
    );
  });

  it('lets the account in again once the lock has run out', async () => {
    await insertAdmin({ email: EMAIL });
    await failTimes(MAX_FAILED_LOGINS, EMAIL);
    expect(
      await authenticate(EMAIL, TEST_PASSWORD, IP, new Date(WINDOW_END.getTime() - 1000)),
    ).toMatchObject({ ok: false, reason: 'throttled' });

    expect(await authenticate(EMAIL, TEST_PASSWORD, IP, WINDOW_END)).toMatchObject({ ok: true });
    expect(await userRow(EMAIL)).toMatchObject({ failed_login_count: 0, locked_until: null });
  });

  it('locks an unknown email in exactly the same way, so a lock reveals nothing', async () => {
    await insertAdmin({ email: EMAIL });
    const known = [
      ...(await failTimes(MAX_FAILED_LOGINS, EMAIL, 20)),
      await authenticate(EMAIL, 'x'.repeat(12), fakeIpHash(20), plus(30)),
    ];
    const unknown = [
      ...(await failTimes(MAX_FAILED_LOGINS, 'nobody@example.com', 21)),
      await authenticate('nobody@example.com', 'x'.repeat(12), fakeIpHash(21), plus(30)),
    ];
    expect(unknown).toEqual(known);
    expect(unknown.at(-1)).toMatchObject({ reason: 'throttled', retryAfterSeconds: 570 });
  });

  it('a successful sign-in clears earlier failures', async () => {
    await insertAdmin({ email: EMAIL });
    await failTimes(MAX_FAILED_LOGINS - 1, EMAIL);
    expect(await authenticate(EMAIL, TEST_PASSWORD, IP, plus(10))).toMatchObject({ ok: true });
    expect(await userRow(EMAIL)).toMatchObject({ failed_login_count: 0, locked_until: null });
    // A fresh allowance: four more failures do not lock the account.
    await failTimes(MAX_FAILED_LOGINS - 1, EMAIL);
    expect(await authenticate(EMAIL, TEST_PASSWORD, IP, plus(20))).toMatchObject({ ok: true });
  });

  it('throttles one address that keeps failing, whichever emails it tries', async () => {
    await insertAdmin({ email: EMAIL });
    const results: LoginResult[] = [];
    for (let attempt = 0; attempt < 22; attempt += 1) {
      results.push(
        await authenticate(`guess-${attempt}@example.com`, 'not the password', IP, plus(attempt)),
      );
    }
    expect(results.slice(0, 20).every((result) => !result.ok && result.reason === 'invalid')).toBe(
      true,
    );
    expect(results[20]).toMatchObject({ ok: false, reason: 'throttled' });
    expect(results[21]).toMatchObject({ ok: false, reason: 'throttled' });
    // The real owner is blocked from that address, but not from another.
    expect(await authenticate(EMAIL, TEST_PASSWORD, IP, plus(30))).toMatchObject({
      ok: false,
      reason: 'throttled',
    });
    expect(await authenticate(EMAIL, TEST_PASSWORD, fakeIpHash(50), plus(31))).toMatchObject({
      ok: true,
    });
    // One audit entry for the pause, not one per blocked request.
    expect(
      (await auditEntries()).filter((entry) => entry.action === 'auth.login_throttled'),
    ).toHaveLength(1);
  });

  it('does not count successful sign-ins against an address', async () => {
    await insertAdmin({ email: EMAIL });
    for (let attempt = 0; attempt < 25; attempt += 1) {
      expect(await authenticate(EMAIL, TEST_PASSWORD, IP, plus(attempt))).toMatchObject({
        ok: true,
      });
    }
  });

  it('shares one allowance between requests whose address is unknown', async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await authenticate(`guess-${attempt}@example.com`, 'not the password', null, plus(attempt));
    }
    expect(
      await authenticate('another@example.com', 'not the password', null, plus(25)),
    ).toMatchObject({ reason: 'throttled' });
    expect((await auditEntries()).every((entry) => entry.ip_hash === null)).toBe(true);
  });

  it('refuses a deactivated user with the generic message, right password or not', async () => {
    const admin = await insertAdmin({ email: EMAIL, isActive: false });
    const result = await authenticate(EMAIL, TEST_PASSWORD, IP, NOW);
    expect(result).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'That email and password do not match. Check both and try again.',
    });
    expect(await auditEntries()).toEqual([
      expect.objectContaining({
        action: 'auth.login_failed',
        entity_id: admin.id,
        summary: `Failed sign-in for ${EMAIL}: the user is deactivated.`,
      }),
    ]);
    expect((await userRow(EMAIL))?.last_login_at).toBeNull();
  });

  it('upgrades a hash made with weaker settings on the next successful sign-in', async () => {
    await insertAdmin({ email: EMAIL });
    const { scryptSync } = await import('node:crypto');
    const salt = Buffer.from('0123456789abcdef');
    const strip = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');
    const weak = `$scrypt$ln=10,r=8,p=1$${strip(salt)}$${strip(scryptSync(TEST_PASSWORD, salt, 32, { N: 1024, r: 8, p: 1 }))}`;
    await db()`update app.admin_users set password_hash = ${weak} where email = ${EMAIL}`;

    expect(await authenticate(EMAIL, TEST_PASSWORD, IP, NOW)).toMatchObject({ ok: true });
    const upgraded = (await userRow(EMAIL))?.password_hash ?? '';
    expect(upgraded).toMatch(/^\$scrypt\$ln=15,r=8,p=3\$/);
    expect(await authenticate(EMAIL, TEST_PASSWORD, IP, plus(1))).toMatchObject({ ok: true });
  });

  it('records a sign-out', async () => {
    const admin = await insertAdmin({ email: EMAIL, displayName: 'Dilip' });
    const signedIn = await authenticate(EMAIL, TEST_PASSWORD, IP, NOW);
    if (!signedIn.ok) throw new Error('Expected the sign-in to succeed.');
    await recordSignOut(signedIn.admin, IP);
    expect((await auditEntries()).at(-1)).toMatchObject({
      action: 'auth.logout',
      actor_admin_id: admin.id,
      summary: 'Dilip signed out.',
    });
  });
});

describe('resolveAdminFromToken (what getAdmin and requireAdmin check)', () => {
  async function tokenFor(adminId: string, sessionVersion: number): Promise<string> {
    return (await createSessionToken({ adminId, sessionVersion })).token;
  }

  it('returns the user for a current token', async () => {
    const admin = await insertAdmin({ email: EMAIL, displayName: 'Dilip', role: 'manager' });
    const resolved = await resolveAdminFromToken(await tokenFor(admin.id, 1));
    expect(resolved).toMatchObject({
      id: admin.id,
      email: EMAIL,
      displayName: 'Dilip',
      role: 'manager',
      isActive: true,
      sessionVersion: 1,
    });
    expect(resolved).not.toHaveProperty('passwordHash');
    expect(resolved).not.toHaveProperty('password_hash');
  });

  it('returns null when there is no token or it is not valid', async () => {
    const admin = await insertAdmin({ email: EMAIL });
    expect(await resolveAdminFromToken(undefined)).toBeNull();
    expect(await resolveAdminFromToken('')).toBeNull();
    expect(await resolveAdminFromToken('not.a.token')).toBeNull();
    const signedElsewhere = (
      await createSessionToken(
        { adminId: admin.id, sessionVersion: 1 },
        { secret: 'another-secret-that-is-long-enough-0123456789' },
      )
    ).token;
    expect(await resolveAdminFromToken(signedElsewhere)).toBeNull();
    const expired = (
      await createSessionToken(
        { adminId: admin.id, sessionVersion: 1 },
        { now: new Date(Date.now() - 13 * 3_600_000) },
      )
    ).token;
    expect(await resolveAdminFromToken(expired)).toBeNull();
  });

  it('returns null for a stale session version: signing out everywhere ends old sessions', async () => {
    const admin = await insertAdmin({ email: EMAIL });
    const oldToken = await tokenFor(admin.id, 1);
    expect(await resolveAdminFromToken(oldToken)).not.toBeNull();

    const bumped = await bumpSessionVersion(admin.id, {
      actor: { kind: 'admin', adminId: admin.id, label: 'Test Owner' },
    });
    expect(bumped).toMatchObject({ ok: true, admin: { sessionVersion: 2 } });

    expect(await resolveAdminFromToken(oldToken)).toBeNull();
    expect(await resolveAdminFromToken(await tokenFor(admin.id, 2))).toMatchObject({
      id: admin.id,
      sessionVersion: 2,
    });
    // A token from the future is no better than one from the past.
    expect(await resolveAdminFromToken(await tokenFor(admin.id, 3))).toBeNull();
  });

  it('returns null once the user is deactivated, and for a user that does not exist', async () => {
    const admin = await insertAdmin({ email: EMAIL });
    const token = await tokenFor(admin.id, 1);
    await db()`update app.admin_users set is_active = false where id = ${admin.id}`;
    expect(await resolveAdminFromToken(token)).toBeNull();
    expect(await findAdminById(admin.id)).toMatchObject({ isActive: false });

    expect(
      await resolveAdminFromToken(await tokenFor('00000000-0000-4000-8000-000000000000', 1)),
    ).toBeNull();
  });
});
