import 'server-only';
import postgres from 'postgres';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { consume, resetRateLimit, type RateLimitRule } from '@/lib/security/rate-limit';
import { throttleKey } from '@/lib/security/ip';
import type { AdminRole } from './access';
import { hashPassword, passwordProblem, verifyPassword } from './password';

// Dashboard users (app.admin_users). Every change here writes its audit entry
// in the same transaction, so the dashboard never has to remember to.
//
// `AdminUser` never carries the password hash. The one function that reads it,
// `findAdminCredentials`, exists for sign-in and for nothing else.

export type { AdminRole };

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  isActive: boolean;
  sessionVersion: number;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminCredentials {
  admin: AdminUser;
  passwordHash: string;
}

/** Who is making a change, for the audit log. */
export interface ChangeContext {
  actor: Actor;
  ipHash?: string | null;
}

export type UserChangeFailure =
  | 'invalid_input'
  | 'email_taken'
  | 'weak_password'
  | 'wrong_password'
  | 'too_many_attempts'
  | 'not_found'
  | 'last_owner';

export type UserChangeResult =
  { ok: true; admin: AdminUser } | { ok: false; reason: UserChangeFailure; message: string };

interface AdminRow {
  id: string;
  email: string;
  display_name: string;
  role: AdminRole;
  is_active: boolean;
  session_version: number;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

type Tx = postgres.TransactionSql;

/** The columns of an `AdminUser`, in one place. Never includes the password hash. */
function adminColumns(sql: postgres.Sql | Tx) {
  return sql`
    id, email, display_name, role, is_active, session_version, failed_login_count,
    locked_until, last_login_at, created_at, updated_at
  `;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const emailSchema = z.email().max(254);
const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !/\p{Cc}/u.test(value));
const roleSchema = z.enum(['owner', 'manager']);

/** Wrong current password while signed in: 5 tries in 15 minutes per user. */
const PASSWORD_CHANGE_RULE: RateLimitRule = { limit: 5, windowSeconds: 15 * 60 };
const PASSWORD_CHANGE_BUCKET = 'password-change';

function toAdmin(row: AdminRow): AdminUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active,
    sessionVersion: row.session_version,
    failedLoginCount: row.failed_login_count,
    lockedUntil: row.locked_until,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function fail(reason: UserChangeFailure, message: string): UserChangeResult {
  return { ok: false, reason, message };
}

const NOT_FOUND = fail('not_found', 'That dashboard user no longer exists.');

/** Emails are stored and compared in lower case. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** The audit actor for a signed-in dashboard user. */
export function actorFor(admin: Pick<AdminUser, 'id' | 'displayName'>): Actor {
  return { kind: 'admin', adminId: admin.id, label: admin.displayName };
}

export async function findAdminById(id: string): Promise<AdminUser | null> {
  if (!UUID.test(id)) return null;
  const sql = db();
  const rows = await sql<AdminRow[]>`
    select ${adminColumns(sql)}
      from app.admin_users
     where id = ${id}
  `;
  const row = rows[0];
  return row ? toAdmin(row) : null;
}

export async function findAdminByEmail(email: string): Promise<AdminUser | null> {
  const sql = db();
  const rows = await sql<AdminRow[]>`
    select ${adminColumns(sql)}
      from app.admin_users
     where email = ${normaliseEmail(email)}
  `;
  const row = rows[0];
  return row ? toAdmin(row) : null;
}

/** For sign-in only: the user together with the stored password hash. */
export async function findAdminCredentials(email: string): Promise<AdminCredentials | null> {
  const sql = db();
  const rows = await sql<(AdminRow & { password_hash: string })[]>`
    select ${adminColumns(sql)}, password_hash
      from app.admin_users
     where email = ${normaliseEmail(email)}
  `;
  const row = rows[0];
  return row ? { admin: toAdmin(row), passwordHash: row.password_hash } : null;
}

/** Every dashboard user, owners first, then by name. */
export async function listAdminUsers(): Promise<AdminUser[]> {
  const sql = db();
  const rows = await sql<AdminRow[]>`
    select ${adminColumns(sql)}
      from app.admin_users
     order by (role = 'owner') desc, lower(display_name), email
  `;
  return rows.map(toAdmin);
}

function isEmailTaken(error: unknown): boolean {
  return (
    error instanceof postgres.PostgresError &&
    error.code === '23505' &&
    error.constraint_name === 'admin_users_email_key'
  );
}

export interface NewAdminUser {
  email: string;
  displayName: string;
  role: AdminRole;
  password: string;
}

export async function createAdminUser(
  input: NewAdminUser,
  context: ChangeContext,
): Promise<UserChangeResult> {
  const email = emailSchema.safeParse(normaliseEmail(input.email));
  if (!email.success) return fail('invalid_input', 'Enter a complete email address.');
  const displayName = displayNameSchema.safeParse(input.displayName);
  if (!displayName.success) {
    return fail('invalid_input', 'Enter a name of up to 120 characters.');
  }
  const role = roleSchema.safeParse(input.role);
  if (!role.success) return fail('invalid_input', 'Choose owner or manager.');
  const problem = passwordProblem(input.password, { email: email.data });
  if (problem) return fail('weak_password', problem);

  const passwordHash = await hashPassword(input.password);
  try {
    const admin = await db().begin(async (tx) => {
      const rows = await tx<AdminRow[]>`
        insert into app.admin_users (email, display_name, password_hash, role)
        values (${email.data}, ${displayName.data}, ${passwordHash}, ${role.data})
        returning ${adminColumns(tx)}
      `;
      const row = rows[0];
      if (!row) throw new Error('The dashboard user was not created.');
      await recordAudit(tx, {
        actor: context.actor,
        action: 'admin_user.create',
        entityType: 'admin_user',
        entityId: row.id,
        summary: `Created dashboard user ${row.email} (${row.role}).`,
        after: { email: row.email, display_name: row.display_name, role: row.role },
        ipHash: context.ipHash,
      });
      return toAdmin(row);
    });
    return { ok: true, admin };
  } catch (error) {
    if (isEmailTaken(error)) {
      return fail('email_taken', 'A dashboard user with that email address already exists.');
    }
    throw error;
  }
}

async function lockUser(tx: Tx, id: string): Promise<AdminRow | null> {
  if (!UUID.test(id)) return null;
  const rows = await tx<AdminRow[]>`
    select ${adminColumns(tx)}
      from app.admin_users
     where id = ${id}
       for update
  `;
  return rows[0] ?? null;
}

/**
 * Locks every active owner and returns their ids. Changes that could remove an
 * owner call this first, before locking the user they change: every such
 * transaction then takes its locks in the same order, so two owners acting on
 * each other at the same moment queue up instead of deadlocking, and the second
 * one sees what the first one did.
 */
async function lockActiveOwners(tx: Tx): Promise<string[]> {
  const owners = await tx<{ id: string }[]>`
    select id from app.admin_users where role = 'owner' and is_active order by id for update
  `;
  return owners.map((owner) => owner.id);
}

const LAST_OWNER = fail(
  'last_owner',
  'This is the only active owner. Make someone else an owner first, so the dashboard is never left without one.',
);

export interface AdminUserChanges {
  displayName?: string;
  role?: AdminRole;
}

/** Changes a user's name or role. The last active owner cannot be made a manager. */
export async function updateAdminUser(
  id: string,
  changes: AdminUserChanges,
  context: ChangeContext,
): Promise<UserChangeResult> {
  let displayName: string | undefined;
  if (changes.displayName !== undefined) {
    const parsed = displayNameSchema.safeParse(changes.displayName);
    if (!parsed.success) return fail('invalid_input', 'Enter a name of up to 120 characters.');
    displayName = parsed.data;
  }
  let role: AdminRole | undefined;
  if (changes.role !== undefined) {
    const parsed = roleSchema.safeParse(changes.role);
    if (!parsed.success) return fail('invalid_input', 'Choose owner or manager.');
    role = parsed.data;
  }

  return db().begin(async (tx): Promise<UserChangeResult> => {
    const activeOwners = await lockActiveOwners(tx);
    const before = await lockUser(tx, id);
    if (!before) return NOT_FOUND;
    const nextName = displayName ?? before.display_name;
    const nextRole = role ?? before.role;
    if (nextName === before.display_name && nextRole === before.role) {
      return { ok: true, admin: toAdmin(before) };
    }
    const losesOwner = before.role === 'owner' && nextRole !== 'owner' && before.is_active;
    if (losesOwner && !activeOwners.some((ownerId) => ownerId !== id)) return LAST_OWNER;

    const rows = await tx<AdminRow[]>`
      update app.admin_users
         set display_name = ${nextName}, role = ${nextRole}
       where id = ${id}
      returning ${adminColumns(tx)}
    `;
    const row = rows[0];
    if (!row) return NOT_FOUND;
    await recordAudit(tx, {
      actor: context.actor,
      action: 'admin_user.update',
      entityType: 'admin_user',
      entityId: row.id,
      summary: `Changed dashboard user ${row.email}.`,
      before: { display_name: before.display_name, role: before.role },
      after: { display_name: row.display_name, role: row.role },
      ipHash: context.ipHash,
    });
    return { ok: true, admin: toAdmin(row) };
  });
}

async function writePassword(
  tx: Tx,
  id: string,
  passwordHash: string,
  audit: { context: ChangeContext; action: string; summary: (email: string) => string },
): Promise<UserChangeResult> {
  // A new password ends every session of the user and clears any sign-in lock.
  const rows = await tx<AdminRow[]>`
    update app.admin_users
       set password_hash = ${passwordHash},
           session_version = session_version + 1,
           failed_login_count = 0,
           locked_until = null
     where id = ${id}
    returning ${adminColumns(tx)}
  `;
  const row = rows[0];
  if (!row) return NOT_FOUND;
  await recordAudit(tx, {
    actor: audit.context.actor,
    action: audit.action,
    entityType: 'admin_user',
    entityId: row.id,
    summary: audit.summary(row.email),
    ipHash: audit.context.ipHash,
  });
  return { ok: true, admin: toAdmin(row) };
}

/**
 * Sets a new password for a user without asking for the old one (an owner
 * helping someone who is locked out). Signs that user out everywhere.
 */
export async function setAdminPassword(
  id: string,
  newPassword: string,
  context: ChangeContext,
): Promise<UserChangeResult> {
  const user = await findAdminById(id);
  if (!user) return NOT_FOUND;
  const problem = passwordProblem(newPassword, { email: user.email });
  if (problem) return fail('weak_password', problem);
  const passwordHash = await hashPassword(newPassword);
  return db().begin((tx) =>
    writePassword(tx, id, passwordHash, {
      context,
      action: 'admin_user.password_reset',
      summary: (email) => `Set a new password for ${email}. All their sessions were ended.`,
    }),
  );
}

/**
 * A signed-in user changes their own password. The current password is checked
 * first. On success every session of the user ends, this one included: call
 * `startSession(result.admin)` straight after to keep the person signed in here.
 */
export async function changeOwnPassword(
  id: string,
  currentPassword: string,
  newPassword: string,
  context: ChangeContext,
): Promise<UserChangeResult> {
  if (!UUID.test(id)) return NOT_FOUND;
  const sql = db();
  const rows = await sql<{ email: string; password_hash: string }[]>`
    select email, password_hash from app.admin_users where id = ${id} and is_active
  `;
  const user = rows[0];
  if (!user) return NOT_FOUND;

  const key = throttleKey('admin', id);
  const attempt = await consume(PASSWORD_CHANGE_BUCKET, key, PASSWORD_CHANGE_RULE);
  if (!attempt.allowed) {
    const minutes = Math.ceil(attempt.retryAfterSeconds / 60);
    return fail(
      'too_many_attempts',
      `Too many attempts with the wrong current password. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    );
  }
  if (!(await verifyPassword(currentPassword, user.password_hash))) {
    await recordAudit(sql, {
      actor: context.actor,
      action: 'admin_user.password_change_failed',
      entityType: 'admin_user',
      entityId: id,
      summary: `A password change for ${user.email} was refused: the current password was wrong.`,
      ipHash: context.ipHash,
    });
    return fail('wrong_password', 'The current password is not right. Nothing was changed.');
  }
  const problem = passwordProblem(newPassword, { email: user.email });
  if (problem) return fail('weak_password', problem);

  const passwordHash = await hashPassword(newPassword);
  const result = await sql.begin((tx) =>
    writePassword(tx, id, passwordHash, {
      context,
      action: 'admin_user.password_change',
      summary: (email) => `${email} changed their password. All their sessions were ended.`,
    }),
  );
  if (result.ok) await resetRateLimit(PASSWORD_CHANGE_BUCKET, key);
  return result;
}

/**
 * Stops a user from signing in and ends their sessions. The row stays: the
 * audit log and the records they created refer to it. The last active owner
 * cannot be deactivated.
 */
export async function deactivateAdminUser(
  id: string,
  context: ChangeContext,
): Promise<UserChangeResult> {
  return db().begin(async (tx): Promise<UserChangeResult> => {
    const activeOwners = await lockActiveOwners(tx);
    const before = await lockUser(tx, id);
    if (!before) return NOT_FOUND;
    if (!before.is_active) return { ok: true, admin: toAdmin(before) };
    if (before.role === 'owner' && !activeOwners.some((ownerId) => ownerId !== id)) {
      return LAST_OWNER;
    }

    const rows = await tx<AdminRow[]>`
      update app.admin_users
         set is_active = false, session_version = session_version + 1
       where id = ${id}
      returning ${adminColumns(tx)}
    `;
    const row = rows[0];
    if (!row) return NOT_FOUND;
    await recordAudit(tx, {
      actor: context.actor,
      action: 'admin_user.deactivate',
      entityType: 'admin_user',
      entityId: row.id,
      summary: `Deactivated dashboard user ${row.email}. They can no longer sign in.`,
      before: { is_active: true },
      after: { is_active: false },
      ipHash: context.ipHash,
    });
    return { ok: true, admin: toAdmin(row) };
  });
}

/** Lets a deactivated user sign in again, with the password they had. */
export async function reactivateAdminUser(
  id: string,
  context: ChangeContext,
): Promise<UserChangeResult> {
  return db().begin(async (tx): Promise<UserChangeResult> => {
    const before = await lockUser(tx, id);
    if (!before) return NOT_FOUND;
    if (before.is_active) return { ok: true, admin: toAdmin(before) };

    const rows = await tx<AdminRow[]>`
      update app.admin_users
         set is_active = true, failed_login_count = 0, locked_until = null
       where id = ${id}
      returning ${adminColumns(tx)}
    `;
    const row = rows[0];
    if (!row) return NOT_FOUND;
    await recordAudit(tx, {
      actor: context.actor,
      action: 'admin_user.reactivate',
      entityType: 'admin_user',
      entityId: row.id,
      summary: `Reactivated dashboard user ${row.email}.`,
      before: { is_active: false },
      after: { is_active: true },
      ipHash: context.ipHash,
    });
    return { ok: true, admin: toAdmin(row) };
  });
}

/**
 * "Sign out everywhere": raises session_version, so every cookie issued before
 * now stops working on its next request. Call `startSession(result.admin)`
 * afterwards if the person should stay signed in on this device.
 */
export async function bumpSessionVersion(
  id: string,
  context: ChangeContext,
): Promise<UserChangeResult> {
  if (!UUID.test(id)) return NOT_FOUND;
  return db().begin(async (tx): Promise<UserChangeResult> => {
    const rows = await tx<AdminRow[]>`
      update app.admin_users
         set session_version = session_version + 1
       where id = ${id}
      returning ${adminColumns(tx)}
    `;
    const row = rows[0];
    if (!row) return NOT_FOUND;
    await recordAudit(tx, {
      actor: context.actor,
      action: 'auth.sign_out_everywhere',
      entityType: 'admin_user',
      entityId: row.id,
      summary: `Ended every session of ${row.email}.`,
      ipHash: context.ipHash,
    });
    return { ok: true, admin: toAdmin(row) };
  });
}
