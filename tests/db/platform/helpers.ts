// Shared by the platform database tests. Every file starts from the base data
// only (docs/DATABASE.md, section 12) and leaves the database that way.
import { db } from '@/lib/db';
import { hashPassword } from '@/lib/auth/password';
import type { AdminRole } from '@/lib/auth/access';

export const TEST_PASSWORD = 'coffee pepper ridge 1930';

/** Empties everything tests create and keeps the property, villas, channels and draft rates. */
export async function resetData(): Promise<void> {
  await db()`
    truncate app.stay_allocations, app.reservations, app.enquiries, app.guests,
             app.notification_outbox, app.audit_log, app.rate_limit_hits,
             app.sync_events, app.sync_runs, app.channel_listings, app.admin_users
      restart identity
  `;
}

/** Closes this file's connection pool so the test database can shut down cleanly. */
export async function closeDb(): Promise<void> {
  const holder = globalThis as unknown as {
    __siriSql?: { end: (options: { timeout: number }) => Promise<void> };
  };
  await holder.__siriSql?.end({ timeout: 5 });
  holder.__siriSql = undefined;
}

let hashedTestPassword: Promise<string> | undefined;

/**
 * Inserts a dashboard user directly, with TEST_PASSWORD. The hash is computed
 * once per file: hashing is slow on purpose.
 */
export async function insertAdmin(
  overrides: {
    email?: string;
    displayName?: string;
    role?: AdminRole;
    isActive?: boolean;
  } = {},
): Promise<{ id: string; email: string }> {
  hashedTestPassword ??= hashPassword(TEST_PASSWORD);
  const email = overrides.email ?? 'owner@example.com';
  const rows = await db()<{ id: string; email: string }[]>`
    insert into app.admin_users (email, display_name, password_hash, role, is_active)
    values (
      ${email},
      ${overrides.displayName ?? 'Test Owner'},
      ${await hashedTestPassword},
      ${overrides.role ?? 'owner'},
      ${overrides.isActive ?? true}
    )
    returning id, email
  `;
  const row = rows[0];
  if (!row) throw new Error('Test user was not inserted.');
  return row;
}

export interface AuditRow {
  action: string;
  actor_admin_id: string | null;
  actor_label: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  ip_hash: string | null;
}

/** The audit log, oldest first. */
export async function auditEntries(): Promise<AuditRow[]> {
  return db()<AuditRow[]>`
    select action, actor_admin_id, actor_label, entity_type, entity_id, summary, ip_hash
      from app.audit_log
     order by id
  `;
}

/** A salted-hash look-alike: 64 hex characters, different for each seed. */
export function fakeIpHash(seed: number): string {
  return seed.toString(16).padStart(2, '0').repeat(32).slice(0, 64);
}
