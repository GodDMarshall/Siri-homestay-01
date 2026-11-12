import { execFile } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { authenticate } from '@/lib/auth/login';
import { verifyPassword } from '@/lib/auth/password';
import { findAdminByEmail, findAdminCredentials } from '@/lib/auth/users';
import { DEV_ADMIN_EMAIL, ensureDevAdmin, saveAdminUser } from '../../../scripts/lib/dev-admin';
import { auditEntries, closeDb, fakeIpHash, resetData } from './helpers';

// The login file is written under .local, like the real one, but never over it.
const LOGIN_FILE = resolve('.local', `test-dev-admin-${process.pid}.txt`);
const options = { file: LOGIN_FILE };

beforeEach(async () => {
  await resetData();
  rmSync(LOGIN_FILE, { force: true });
});
afterAll(async () => {
  rmSync(LOGIN_FILE, { force: true });
  await resetData();
  await closeDb();
});

describe('ensureDevAdmin', () => {
  it('creates the local owner with a random password on first run and writes both down', async () => {
    const login = await ensureDevAdmin(db(), options);

    expect(login).toEqual({
      email: 'owner@sirihomestay.local',
      password: expect.stringMatching(/^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/),
      created: true,
    });
    expect(DEV_ADMIN_EMAIL).toBe('owner@sirihomestay.local');
    expect(await findAdminByEmail(login.email)).toMatchObject({
      role: 'owner',
      isActive: true,
      displayName: 'Local owner',
    });

    const file = readFileSync(LOGIN_FILE, 'utf8');
    expect(file).toContain(`Email:    ${login.email}`);
    expect(file).toContain(`Password: ${login.password}`);
    expect(file).toMatch(/local development on this computer only/);

    // The password works for a real sign-in and is stored only as a hash.
    expect(await authenticate(login.email, login.password, fakeIpHash(1))).toMatchObject({
      ok: true,
    });
    const stored = await findAdminCredentials(login.email);
    expect(stored?.passwordHash).toMatch(/^\$scrypt\$/);
    expect(stored?.passwordHash).not.toContain(login.password);
    expect((await auditEntries())[0]).toMatchObject({
      action: 'admin_user.create',
      actor_admin_id: null,
      actor_label: 'Local development setup (npm run dev)',
    });
  });

  it('returns the stored password on later runs and changes nothing', async () => {
    const first = await ensureDevAdmin(db(), options);
    const before = await findAdminCredentials(first.email);

    const second = await ensureDevAdmin(db(), options);
    const third = await ensureDevAdmin(db(), options);

    expect(second).toEqual({ email: first.email, password: first.password, created: false });
    expect(third).toEqual(second);
    expect(await findAdminCredentials(first.email)).toEqual(before);
    expect(
      (await auditEntries()).filter((entry) => entry.entity_type === 'admin_user'),
    ).toHaveLength(1);
  });

  it('issues a new password when the file is gone: nobody knows the old one', async () => {
    const first = await ensureDevAdmin(db(), options);
    rmSync(LOGIN_FILE);

    const repaired = await ensureDevAdmin(db(), options);

    expect(repaired.created).toBe(true);
    expect(repaired.password).not.toBe(first.password);
    expect(readFileSync(LOGIN_FILE, 'utf8')).toContain(`Password: ${repaired.password}`);
    const stored = await findAdminCredentials(first.email);
    expect(await verifyPassword(repaired.password, stored?.passwordHash ?? '')).toBe(true);
    expect(await verifyPassword(first.password, stored?.passwordHash ?? '')).toBe(false);
    expect(await ensureDevAdmin(db(), options)).toEqual({ ...repaired, created: false });
  });

  it('recreates the user with the password already written down after the database was reset', async () => {
    const first = await ensureDevAdmin(db(), options);
    await resetData();
    expect(await findAdminByEmail(first.email)).toBeNull();

    const again = await ensureDevAdmin(db(), options);

    expect(again).toEqual({ email: first.email, password: first.password, created: true });
    expect(await authenticate(first.email, first.password, fakeIpHash(1))).toMatchObject({
      ok: true,
    });
  });

  it('refuses a database that is not on this computer, before doing anything', async () => {
    const remote = postgres('postgres://someone:secret@db.example.com:5432/production', { max: 1 });
    try {
      await expect(ensureDevAdmin(remote, options)).rejects.toThrow(
        /only ever created in a database on this computer/,
      );
    } finally {
      await remote.end({ timeout: 0 });
    }
    expect(existsSync(LOGIN_FILE)).toBe(false);
  });
});

describe('saveAdminUser', () => {
  const actorLabel = 'Command line (npm run admin:create)';

  it('creates a manager by default and audits it', async () => {
    const saved = await saveAdminUser(db(), {
      email: ' New.Person@Example.com ',
      password: 'a long phrase of my own',
      displayName: ' New Person ',
      actorLabel,
    });
    expect(saved).toMatchObject({
      email: 'new.person@example.com',
      displayName: 'New Person',
      role: 'manager',
      created: true,
    });
    expect(
      await authenticate('new.person@example.com', 'a long phrase of my own', fakeIpHash(1)),
    ).toMatchObject({ ok: true });
    expect((await auditEntries())[0]).toMatchObject({
      action: 'admin_user.create',
      actor_label: actorLabel,
      entity_id: saved.id,
      summary: 'Created dashboard user new.person@example.com (manager) from the command line.',
    });
  });

  it('resets an existing user: new password, active again, lock cleared, signed out everywhere', async () => {
    const created = await saveAdminUser(db(), {
      email: 'owner@example.com',
      password: 'the first long password',
      displayName: 'Dilip',
      role: 'owner',
      actorLabel,
    });
    await db()`
      update app.admin_users
         set is_active = false, failed_login_count = 5, locked_until = now() + interval '10 minutes'
       where id = ${created.id}
    `;
    await db()`
      insert into app.rate_limit_hits (bucket, key_hash, window_start, count)
      values ('login:account', 'some-account-key', now(), 9), ('enquiry', 'some-address-key', now(), 3)
    `;

    const reset = await saveAdminUser(db(), {
      email: 'OWNER@example.com',
      password: 'the second long password',
      actorLabel,
    });

    expect(reset).toMatchObject({
      id: created.id,
      displayName: 'Dilip',
      role: 'owner',
      created: false,
    });
    expect(await findAdminByEmail('owner@example.com')).toMatchObject({
      isActive: true,
      failedLoginCount: 0,
      lockedUntil: null,
      sessionVersion: 2,
    });
    expect(
      await authenticate('owner@example.com', 'the first long password', fakeIpHash(1)),
    ).toMatchObject({ ok: false });
    expect(
      await authenticate('owner@example.com', 'the second long password', fakeIpHash(2)),
    ).toMatchObject({ ok: true });
    // The sign-in throttle for accounts was cleared; other buckets were left alone.
    const buckets = await db()<
      { bucket: string }[]
    >`select bucket from app.rate_limit_hits where key_hash like 'some-%'`;
    expect(buckets).toEqual([{ bucket: 'enquiry' }]);
    expect((await auditEntries()).map((entry) => entry.action).slice(0, 2)).toEqual([
      'admin_user.create',
      'admin_user.password_reset',
    ]);
  });

  it('refuses a bad email, a weak password and a new user without a name', async () => {
    const good = {
      email: 'person@example.com',
      password: 'a long phrase of my own',
      displayName: 'Person',
      actorLabel,
    };
    await expect(saveAdminUser(db(), { ...good, email: 'not-an-email' })).rejects.toThrow(
      /not a complete email address/,
    );
    await expect(saveAdminUser(db(), { ...good, password: 'short' })).rejects.toThrow(
      /at least 12 characters/,
    );
    await expect(saveAdminUser(db(), { ...good, displayName: undefined })).rejects.toThrow(
      /needs a name/,
    );
    await expect(saveAdminUser(db(), { ...good, displayName: '   ' })).rejects.toThrow(
      /between 1 and 120/,
    );
    expect(await findAdminByEmail('person@example.com')).toBeNull();
    expect(await auditEntries()).toEqual([]);
  });
});

describe('npm run admin:create', () => {
  const tsx = join('node_modules', 'tsx', 'dist', 'cli.mjs');

  function run(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((done) => {
      execFile(
        process.execPath,
        [tsx, join('scripts', 'admin-create.ts'), ...args],
        { env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL }, timeout: 60_000 },
        (error, stdout, stderr) => {
          const code = error && typeof error.code === 'number' ? error.code : error ? 1 : 0;
          done({ code, stdout, stderr });
        },
      );
    });
  }

  it('creates the first user as an owner and prints a generated password once', async () => {
    const result = await run(['--email', 'Dilip@Example.com', '--name', 'Dilip Arya']);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(
      /Created dashboard user dilip@example\.com \(Dilip Arya, owner\) in "siri_homestay_test" on 127\.0\.0\.1:\d+\./,
    );
    expect(result.stdout).not.toMatch(/postgres:postgres|postgres:\/\//);
    const password = /Password: (\S+)/.exec(result.stdout)?.[1] ?? '';
    expect(password).toMatch(/^[a-z2-9]{5}(-[a-z2-9]{5}){3}$/);

    expect(await authenticate('dilip@example.com', password, fakeIpHash(1))).toMatchObject({
      ok: true,
      admin: { role: 'owner', displayName: 'Dilip Arya' },
    });
  }, 60_000);

  it('makes later users managers, and takes the dash-free form and a password of your own', async () => {
    expect((await run(['--email', 'owner@example.com', '--name', 'Owner'])).code).toBe(0);
    const result = await run([
      'email=ganesh@example.com',
      'name=Ganesh K',
      'password=a long phrase of my own',
    ]);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(
      /Created dashboard user ganesh@example\.com \(Ganesh K, manager\)/,
    );
    expect(result.stdout).not.toContain('a long phrase of my own');
    expect(result.stdout).toMatch(/shell history/);
    expect(
      await authenticate('ganesh@example.com', 'a long phrase of my own', fakeIpHash(1)),
    ).toMatchObject({ ok: true, admin: { role: 'manager' } });
  }, 60_000);

  it('resets an existing user without needing the name again', async () => {
    const first = await run(['--email', 'owner@example.com', '--name', 'Owner']);
    const firstPassword = /Password: (\S+)/.exec(first.stdout)?.[1] ?? '';
    const second = await run(['--email', 'owner@example.com', '--role', 'manager']);
    const secondPassword = /Password: (\S+)/.exec(second.stdout)?.[1] ?? '';

    expect(second.code).toBe(0);
    expect(second.stdout).toMatch(/Reset dashboard user owner@example\.com \(Owner, manager\)/);
    expect(secondPassword).not.toBe(firstPassword);
    expect(await authenticate('owner@example.com', firstPassword, fakeIpHash(1))).toMatchObject({
      ok: false,
    });
    expect(await authenticate('owner@example.com', secondPassword, fakeIpHash(2))).toMatchObject({
      ok: true,
    });
  }, 60_000);

  it('explains what is wrong and changes nothing', async () => {
    const noName = await run(['--email', 'new@example.com']);
    expect(noName.code).toBe(1);
    expect(noName.stderr).toMatch(
      /No dashboard user has the email new@example\.com\. To create one, give their name as well/,
    );

    const badRole = await run(['--email', 'new@example.com', '--name', 'New', '--role', 'admin']);
    expect(badRole.code).toBe(1);
    expect(badRole.stderr).toMatch(/--role must be "owner" or "manager"/);

    const weak = await run(['--email', 'new@example.com', '--name', 'New', '--password', 'short']);
    expect(weak.code).toBe(1);
    expect(weak.stderr).toMatch(/at least 12 characters/);

    const unknown = await run(['something']);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toMatch(/Did not understand "something"/);

    const noEmail = await run([]);
    expect(noEmail.code).toBe(1);
    expect(noEmail.stderr).toMatch(/An email address is needed/);

    expect(await findAdminByEmail('new@example.com')).toBeNull();
    const help = await run(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toMatch(/npm run admin:create -- --email/);
  }, 120_000);
});
