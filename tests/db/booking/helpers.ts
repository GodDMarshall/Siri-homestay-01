// Shared by the booking database tests. Each test file calls `resetBookingData`
// before it starts (and usually before each test), so the files can run in any
// order and never see one another's rows.
import type { Actor } from '@/lib/audit';
import type { GuestInput } from '@/lib/booking';
import { addDays, todayInTimeZone } from '@/lib/dates';
import { db } from '@/lib/db';

// The pool is created on the first call of db(), which comes after this line:
// a wider pool lets the concurrency tests put many transactions in flight at
// the same moment.
process.env.DATABASE_POOL_MAX ??= '12';

export const SYSTEM: Actor = { kind: 'system', label: 'Booking tests' };
export const VISITOR: Actor = { kind: 'public', label: 'Website visitor' };

const ADMIN_EMAIL = 'booking-tests@example.com';

/** A digest-shaped value, as `src/lib/security` would produce (never an address). */
export const IP_HASH = 'a'.repeat(64);

/** Today at the property, moved by a number of days. */
export function day(offset = 0): string {
  return addDays(todayInTimeZone(), offset);
}

/**
 * Empties everything the booking tests write and puts the base data back the
 * way the seed left it: five active villas, default property settings.
 */
export async function resetBookingData(): Promise<void> {
  const sql = db();
  await sql`
    truncate app.stay_allocations, app.reservations, app.enquiries, app.guests, app.audit_log
    restart identity
  `;
  await sql`delete from app.rate_plans where name like 'Test %'`;
  await sql`delete from app.units where code like 'test-%'`;
  await sql`delete from app.room_types where code like 'test-%'`;
  await sql`
    update app.units set status = 'active', notes = null
    where status <> 'active' or notes is not null
  `;
  await sql`
    update app.properties
    set check_in_time = null, check_out_time = null, min_nights = 1, max_nights = 30,
        booking_window_days = 365, max_guests_per_enquiry = 40, public_availability = false,
        notify_email = null, contact_phone = null
    where slug = 'siri-homestay'
  `;
}

/** Ends the connection pool of this test file. */
export async function closeDb(): Promise<void> {
  await db().end({ timeout: 5 });
  (globalThis as { __siriSql?: unknown }).__siriSql = undefined;
}

/** Ids of the seeded villas by code: `villa-1` to `villa-5`. */
export async function villaIds(): Promise<Record<string, string>> {
  const rows = await db()<{ id: string; code: string }[]>`
    select id, code from app.units where code like 'villa-%' order by code
  `;
  return Object.fromEntries(rows.map((row) => [row.code, row.id]));
}

/** A dashboard user to act as. Created on first use; removed by `removeAdmin`. */
export async function ensureAdmin(): Promise<Actor & { kind: 'admin' }> {
  const rows = await db()<{ id: string }[]>`
    insert into app.admin_users (email, display_name, password_hash, role)
    values (${ADMIN_EMAIL}, 'Booking Tests', 'not-a-usable-hash', 'owner')
    on conflict (email) do update set display_name = excluded.display_name
    returning id
  `;
  const row = rows[0];
  if (!row) throw new Error('The test dashboard user could not be created.');
  return { kind: 'admin', adminId: row.id, label: 'Booking Tests' };
}

/** Call after `resetBookingData`, once nothing refers to the user any more. */
export async function removeAdmin(): Promise<void> {
  await db()`delete from app.admin_users where email = ${ADMIN_EMAIL}`;
}

const NUMBER_WORDS = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
];

/** Clearly fictional contact details: example.com addresses and +91 00000 numbers. */
export function testGuest(
  index: number,
): Required<Pick<GuestInput, 'fullName' | 'email' | 'phone'>> {
  const word = NUMBER_WORDS[index] ?? String(index);
  return {
    fullName: `Test Guest ${word}`,
    email: `test.guest.${word.toLowerCase()}@example.com`,
    phone: `+91 00000 ${String(index).padStart(5, '0')}`,
  };
}

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorLabel: string;
  actorAdminId: string | null;
  summary: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ipHash: string | null;
}

/** Audit entries, oldest first, optionally for one record or one action. */
export async function auditRows(
  filter: { entityType?: string; entityId?: string; action?: string } = {},
): Promise<AuditRow[]> {
  const sql = db();
  return sql<AuditRow[]>`
    select
      l.id::text as id,
      l.action,
      l.entity_type as "entityType",
      l.entity_id as "entityId",
      l.actor_label as "actorLabel",
      l.actor_admin_id as "actorAdminId",
      l.summary,
      l.before,
      l.after,
      l.ip_hash as "ipHash"
    from app.audit_log l
    where true
      ${filter.entityType ? sql`and l.entity_type = ${filter.entityType}` : sql``}
      ${filter.entityId ? sql`and l.entity_id = ${filter.entityId}` : sql``}
      ${filter.action ? sql`and l.action = ${filter.action}` : sql``}
    order by l.id
  `;
}

export interface AllocationRow {
  id: string;
  unitCode: string;
  kind: string;
  reservationId: string | null;
  startsOn: string;
  endsOn: string;
  isActive: boolean;
  reason: string | null;
}

/** Rows of app.stay_allocations as they are, by unit and start. */
export async function allocationRows(
  filter: { reservationId?: string; activeOnly?: boolean } = {},
): Promise<AllocationRow[]> {
  const sql = db();
  return sql<AllocationRow[]>`
    select
      a.id,
      u.code as "unitCode",
      a.kind,
      a.reservation_id as "reservationId",
      a.starts_on::text as "startsOn",
      a.ends_on::text as "endsOn",
      a.is_active as "isActive",
      a.reason
    from app.stay_allocations a
    join app.units u on u.id = a.unit_id
    where true
      ${filter.reservationId ? sql`and a.reservation_id = ${filter.reservationId}` : sql``}
      ${filter.activeOnly ? sql`and a.is_active` : sql``}
    order by u.code, a.starts_on, a.id
  `;
}

/**
 * Proof that the calendar is sound: the number of pairs of active allocations
 * that share a night on the same unit. Always 0 in a healthy database.
 */
export async function countDoubleBookedNights(): Promise<number> {
  const rows = await db()<{ total: number }[]>`
    select count(*)::int as total
    from app.stay_allocations a
    join app.stay_allocations b
      on b.unit_id = a.unit_id
     and b.id > a.id
     and b.is_active
     and a.starts_on < b.ends_on
     and b.starts_on < a.ends_on
    where a.is_active
  `;
  return rows[0]?.total ?? 0;
}

export async function tableCount(
  table: 'reservations' | 'enquiries' | 'guests' | 'stay_allocations',
) {
  const sql = db();
  const rows = await sql<{ total: number }[]>`
    select count(*)::int as total from ${sql(`app.${table}`)}
  `;
  return rows[0]?.total ?? 0;
}
