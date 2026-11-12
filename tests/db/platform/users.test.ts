import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { authenticate } from '@/lib/auth/login';
import { verifyPassword } from '@/lib/auth/password';
import {
  actorFor,
  changeOwnPassword,
  createAdminUser,
  deactivateAdminUser,
  findAdminByEmail,
  findAdminById,
  findAdminCredentials,
  listAdminUsers,
  reactivateAdminUser,
  setAdminPassword,
  updateAdminUser,
  type ChangeContext,
} from '@/lib/auth/users';
import {
  TEST_PASSWORD,
  auditEntries,
  closeDb,
  fakeIpHash,
  insertAdmin,
  resetData,
} from './helpers';

const NEW_PASSWORD = 'bamboo lamplight after rain';
const IP = fakeIpHash(1);
const SYSTEM: ChangeContext = { actor: { kind: 'system', label: 'Test' }, ipHash: IP };

beforeEach(resetData);
afterAll(async () => {
  await resetData();
  await closeDb();
});

describe('createAdminUser', () => {
  it('creates a user who can sign in, and audits it', async () => {
    const result = await createAdminUser(
      {
        email: '  Manager@Example.com ',
        displayName: '  Ganesh ',
        role: 'manager',
        password: NEW_PASSWORD,
      },
      SYSTEM,
    );
    if (!result.ok) throw new Error(result.message);

    expect(result.admin).toMatchObject({
      email: 'manager@example.com',
      displayName: 'Ganesh',
      role: 'manager',
      isActive: true,
      sessionVersion: 1,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
    });
    expect(result.admin).not.toHaveProperty('passwordHash');
    expect(await authenticate('manager@example.com', NEW_PASSWORD, IP)).toMatchObject({ ok: true });

    const stored = await findAdminCredentials('MANAGER@example.com');
    expect(stored?.passwordHash).toMatch(/^\$scrypt\$/);
    expect(stored?.passwordHash).not.toContain(NEW_PASSWORD);

    const [created] = await auditEntries();
    expect(created).toEqual({
      action: 'admin_user.create',
      actor_admin_id: null,
      actor_label: 'Test',
      entity_type: 'admin_user',
      entity_id: result.admin.id,
      summary: 'Created dashboard user manager@example.com (manager).',
      ip_hash: IP,
    });
    const audit = await db()<
      { after: unknown }[]
    >`select after from app.audit_log where action = 'admin_user.create'`;
    expect(JSON.stringify(audit)).not.toMatch(/scrypt|bamboo/);
  });

  it('refuses a duplicate email, in any case', async () => {
    await insertAdmin({ email: 'owner@example.com' });
    const result = await createAdminUser(
      {
        email: 'OWNER@example.com',
        displayName: 'Second',
        role: 'manager',
        password: NEW_PASSWORD,
      },
      SYSTEM,
    );
    expect(result).toMatchObject({ ok: false, reason: 'email_taken' });
    expect(await listAdminUsers()).toHaveLength(1);
    expect(await auditEntries()).toEqual([]);
  });

  it.each([
    ['an incomplete email', { email: 'not-an-email' }, 'invalid_input'],
    ['an empty name', { displayName: '   ' }, 'invalid_input'],
    ['a name with a line break', { displayName: 'Two\nLines' }, 'invalid_input'],
    ['a role that does not exist', { role: 'admin' as never }, 'invalid_input'],
    ['a short password', { password: 'short' }, 'weak_password'],
    [
      'the email as the password',
      { email: 'person@example.com', password: 'person@example.com' },
      'weak_password',
    ],
  ])('refuses %s and writes nothing', async (_label, overrides, reason) => {
    const result = await createAdminUser(
      {
        email: 'person@example.com',
        displayName: 'Person',
        role: 'manager',
        password: NEW_PASSWORD,
        ...overrides,
      },
      SYSTEM,
    );
    expect(result).toMatchObject({ ok: false, reason });
    if (!result.ok) expect(result.message.length).toBeGreaterThan(10);
    expect(await listAdminUsers()).toEqual([]);
  });
});

describe('finding users', () => {
  it('finds by id and by email, and never returns the hash', async () => {
    const admin = await insertAdmin({ email: 'owner@example.com', displayName: 'Dilip' });
    expect(await findAdminById(admin.id)).toMatchObject({
      id: admin.id,
      email: 'owner@example.com',
      displayName: 'Dilip',
    });
    expect(await findAdminByEmail(' Owner@Example.com')).toMatchObject({ id: admin.id });
    expect(JSON.stringify(await findAdminById(admin.id))).not.toMatch(/scrypt/);
    expect(await findAdminById('00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(await findAdminById("x' or '1'='1")).toBeNull();
    expect(await findAdminByEmail('nobody@example.com')).toBeNull();
  });

  it('lists owners first, then by name', async () => {
    await insertAdmin({ email: 'c@example.com', displayName: 'Chandra', role: 'manager' });
    await insertAdmin({ email: 'b@example.com', displayName: 'bhavya', role: 'owner' });
    await insertAdmin({ email: 'a@example.com', displayName: 'Anil', role: 'manager' });
    expect((await listAdminUsers()).map((user) => user.displayName)).toEqual([
      'bhavya',
      'Anil',
      'Chandra',
    ]);
  });

  it('builds the audit actor for a user', () => {
    expect(actorFor({ id: 'abc', displayName: 'Dilip' })).toEqual({
      kind: 'admin',
      adminId: 'abc',
      label: 'Dilip',
    });
  });
});

describe('passwords', () => {
  it('setAdminPassword replaces the password, ends sessions and clears a lock', async () => {
    const owner = await insertAdmin({ email: 'owner@example.com', displayName: 'Dilip' });
    const manager = await insertAdmin({ email: 'manager@example.com', role: 'manager' });
    await db()`update app.admin_users set failed_login_count = 5, locked_until = now() + interval '10 minutes' where id = ${manager.id}`;

    const result = await setAdminPassword(manager.id, NEW_PASSWORD, {
      actor: actorFor({ id: owner.id, displayName: 'Dilip' }),
    });
    expect(result).toMatchObject({
      ok: true,
      admin: { sessionVersion: 2, failedLoginCount: 0, lockedUntil: null },
    });

    const stored = await findAdminCredentials('manager@example.com');
    expect(await verifyPassword(NEW_PASSWORD, stored?.passwordHash ?? '')).toBe(true);
    expect(await verifyPassword(TEST_PASSWORD, stored?.passwordHash ?? '')).toBe(false);
    expect((await auditEntries()).at(-1)).toMatchObject({
      action: 'admin_user.password_reset',
      actor_admin_id: owner.id,
      entity_id: manager.id,
    });
  });

  it('setAdminPassword refuses a weak password and an unknown user', async () => {
    const admin = await insertAdmin();
    expect(await setAdminPassword(admin.id, 'too short', SYSTEM)).toMatchObject({
      ok: false,
      reason: 'weak_password',
    });
    expect(
      await setAdminPassword('00000000-0000-4000-8000-000000000000', NEW_PASSWORD, SYSTEM),
    ).toMatchObject({ ok: false, reason: 'not_found' });
    expect((await findAdminById(admin.id))?.sessionVersion).toBe(1);
  });

  it('changeOwnPassword needs the current password', async () => {
    const admin = await insertAdmin({ email: 'owner@example.com', displayName: 'Dilip' });
    const context: ChangeContext = {
      actor: actorFor({ id: admin.id, displayName: 'Dilip' }),
      ipHash: IP,
    };

    expect(
      await changeOwnPassword(admin.id, 'wrong current password', NEW_PASSWORD, context),
    ).toMatchObject({ ok: false, reason: 'wrong_password' });
    expect(await changeOwnPassword(admin.id, TEST_PASSWORD, 'short', context)).toMatchObject({
      ok: false,
      reason: 'weak_password',
    });
    expect((await findAdminById(admin.id))?.sessionVersion).toBe(1);

    const changed = await changeOwnPassword(admin.id, TEST_PASSWORD, NEW_PASSWORD, context);
    expect(changed).toMatchObject({ ok: true, admin: { id: admin.id, sessionVersion: 2 } });
    expect(await authenticate('owner@example.com', NEW_PASSWORD, IP)).toMatchObject({ ok: true });
    expect(await authenticate('owner@example.com', TEST_PASSWORD, IP)).toMatchObject({ ok: false });

    const actions = (await auditEntries()).map((entry) => entry.action);
    expect(actions.slice(0, 2)).toEqual([
      'admin_user.password_change_failed',
      'admin_user.password_change',
    ]);
  });

  it('changeOwnPassword stops guessing at the current password', async () => {
    const admin = await insertAdmin();
    const context: ChangeContext = { actor: actorFor({ id: admin.id, displayName: 'Test Owner' }) };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await changeOwnPassword(admin.id, `guess number ${attempt}`, NEW_PASSWORD, context),
      ).toMatchObject({ reason: 'wrong_password' });
    }
    // Even the right one is refused now, until the window has passed.
    expect(await changeOwnPassword(admin.id, TEST_PASSWORD, NEW_PASSWORD, context)).toMatchObject({
      ok: false,
      reason: 'too_many_attempts',
    });
    expect((await findAdminById(admin.id))?.sessionVersion).toBe(1);
  });
});

describe('role, name and deactivation', () => {
  it('changes name and role and records before and after', async () => {
    const owner = await insertAdmin({ email: 'owner@example.com' });
    const manager = await insertAdmin({
      email: 'manager@example.com',
      displayName: 'Ganesh',
      role: 'manager',
    });

    const result = await updateAdminUser(
      manager.id,
      { displayName: ' Ganesh K ', role: 'owner' },
      SYSTEM,
    );
    expect(result).toMatchObject({ ok: true, admin: { displayName: 'Ganesh K', role: 'owner' } });
    const audit = await db()<
      { before: unknown; after: unknown }[]
    >`select before, after from app.audit_log where action = 'admin_user.update'`;
    expect(audit).toEqual([
      {
        before: { display_name: 'Ganesh', role: 'manager' },
        after: { display_name: 'Ganesh K', role: 'owner' },
      },
    ]);

    // Saving the same values again changes nothing and writes nothing.
    expect(await updateAdminUser(manager.id, { displayName: 'Ganesh K' }, SYSTEM)).toMatchObject({
      ok: true,
    });
    expect(
      (await auditEntries()).filter((entry) => entry.action === 'admin_user.update'),
    ).toHaveLength(1);
    expect(await updateAdminUser(owner.id, { displayName: '' }, SYSTEM)).toMatchObject({
      ok: false,
      reason: 'invalid_input',
    });
  });

  it('never leaves the dashboard without an active owner', async () => {
    const owner = await insertAdmin({ email: 'owner@example.com' });
    const manager = await insertAdmin({ email: 'manager@example.com', role: 'manager' });

    expect(await deactivateAdminUser(owner.id, SYSTEM)).toMatchObject({
      ok: false,
      reason: 'last_owner',
    });
    expect(await updateAdminUser(owner.id, { role: 'manager' }, SYSTEM)).toMatchObject({
      ok: false,
      reason: 'last_owner',
    });
    expect(await findAdminById(owner.id)).toMatchObject({ isActive: true, role: 'owner' });

    // With a second owner the first may step down or be deactivated.
    await updateAdminUser(manager.id, { role: 'owner' }, SYSTEM);
    expect(await deactivateAdminUser(owner.id, SYSTEM)).toMatchObject({
      ok: true,
      admin: { isActive: false },
    });
    // ...and now the second is the last one.
    expect(await deactivateAdminUser(manager.id, SYSTEM)).toMatchObject({
      ok: false,
      reason: 'last_owner',
    });
  });

  it('two owners deactivating each other at the same moment cannot both succeed', async () => {
    const first = await insertAdmin({ email: 'first@example.com' });
    const second = await insertAdmin({ email: 'second@example.com' });
    const results = await Promise.all([
      deactivateAdminUser(first.id, SYSTEM),
      deactivateAdminUser(second.id, SYSTEM),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(
      (await listAdminUsers()).filter((user) => user.isActive && user.role === 'owner'),
    ).toHaveLength(1);
  });

  it('a deactivated user cannot sign in, loses their sessions, and can be brought back', async () => {
    await insertAdmin({ email: 'owner@example.com' });
    const manager = await insertAdmin({ email: 'manager@example.com', role: 'manager' });

    const off = await deactivateAdminUser(manager.id, SYSTEM);
    expect(off).toMatchObject({ ok: true, admin: { isActive: false, sessionVersion: 2 } });
    expect(await authenticate('manager@example.com', TEST_PASSWORD, IP)).toMatchObject({
      ok: false,
      reason: 'invalid',
    });
    // Doing it twice is harmless.
    expect(await deactivateAdminUser(manager.id, SYSTEM)).toMatchObject({
      ok: true,
      admin: { sessionVersion: 2 },
    });

    const on = await reactivateAdminUser(manager.id, SYSTEM);
    expect(on).toMatchObject({
      ok: true,
      admin: { isActive: true, failedLoginCount: 0, lockedUntil: null },
    });
    expect(await authenticate('manager@example.com', TEST_PASSWORD, fakeIpHash(2))).toMatchObject({
      ok: true,
    });

    const actions = (await auditEntries()).map((entry) => entry.action);
    expect(actions).toContain('admin_user.deactivate');
    expect(actions).toContain('admin_user.reactivate');
    expect(await deactivateAdminUser('not-an-id', SYSTEM)).toMatchObject({
      ok: false,
      reason: 'not_found',
    });
  });
});
