// Shared by the enquiry database tests. Every file starts from the base data
// (the property with its default settings, five active villas, the channels)
// and leaves the database that way.
import postgres from 'postgres';
import { vi } from 'vitest';
import { addDays, todayInTimeZone } from '@/lib/dates';
import { db } from '@/lib/db';
import type { EnquirySubmission, RequestFacts } from '@/lib/enquiry/submit';
import { issueFormToken } from '@/lib/enquiry/spam-guard';
import { clientIpHash } from '@/lib/security/ip';

/** An address from the block reserved for documentation: nobody's real one. */
export const VISITOR_ADDRESS = '203.0.113.7';

/** The salted hash the site would compute for a request from that address. */
export function ipHashOf(address: string): string {
  const hash = clientIpHash({ get: (name) => (name === 'x-forwarded-for' ? address : null) });
  if (!hash) throw new Error(`No hash for ${address}`);
  return hash;
}

export function factsFor(address: string = VISITOR_ADDRESS): RequestFacts {
  return { ipHash: ipHashOf(address), userAgent: 'Vitest (enquiry tests)' };
}

/** Today at the property, moved by a number of days. */
export function day(offset = 0): string {
  return addDays(todayInTimeZone(), offset);
}

/**
 * A form a real visitor would send: fictional details, dates a month ahead, and
 * a token issued twenty seconds before `now`, so the two robot checks pass.
 */
export function submission(
  overrides: Partial<EnquirySubmission> = {},
  now: Date = new Date(),
): EnquirySubmission {
  return {
    fullName: 'Test Guest Enquiry',
    phone: '+91 00000 14142',
    email: 'test.guest.enquiry@example.com',
    checkIn: day(30),
    checkOut: day(32),
    adults: 2,
    children: 1,
    villas: 1,
    message: 'Is breakfast included?',
    room: 'timber-room',
    consent: true,
    honeypot: '',
    formToken: issueFormToken({ now: new Date(now.getTime() - 20_000) }),
    ...overrides,
  };
}

/** Empties everything an enquiry writes, and puts the settings and the villas back. */
export async function resetEnquiryData(): Promise<void> {
  const sql = db();
  await sql`
    truncate app.stay_allocations, app.reservations, app.enquiries, app.guests,
             app.notification_outbox, app.audit_log, app.rate_limit_hits
      restart identity
  `;
  await sql`update app.units set status = 'active' where status <> 'active'`;
  await sql`
    update app.properties
       set min_nights = 1, max_nights = 30, booking_window_days = 365,
           max_guests_per_enquiry = 40, public_availability = false, notify_email = null
     where slug = 'siri-homestay'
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

/** How many rows each table an enquiry could touch holds. */
export async function rowCounts(): Promise<Record<string, number>> {
  const rows = await db()<{ name: string; total: number }[]>`
    select 'enquiries' as name, count(*)::int as total from app.enquiries
    union all select 'guests', count(*)::int from app.guests
    union all select 'outbox', count(*)::int from app.notification_outbox
    union all select 'audit', count(*)::int from app.audit_log
    union all select 'allocations', count(*)::int from app.stay_allocations
    union all select 'rateLimitHits', coalesce(sum(count), 0)::int from app.rate_limit_hits
  `;
  return Object.fromEntries(rows.map((row) => [row.name, row.total]));
}

export const NOTHING_STORED = {
  enquiries: 0,
  guests: 0,
  outbox: 0,
  audit: 0,
  allocations: 0,
  rateLimitHits: 0,
};

/** Hits counted in one bucket, over all its keys and windows. */
export async function hitsIn(bucket: string): Promise<number> {
  const rows = await db()<{ total: number }[]>`
    select coalesce(sum(count), 0)::int as total from app.rate_limit_hits where bucket = ${bucket}
  `;
  return rows[0]?.total ?? 0;
}

/**
 * Runs `work` while the application's connection pool points at a port where
 * nothing listens: every query fails the way it does when the database is
 * down. The real pool is put back afterwards. Returns what was written to the
 * server's log meanwhile.
 */
export async function withDatabaseDown<T>(
  work: () => Promise<T>,
): Promise<{ result: T; logged: string[] }> {
  const holder = globalThis as unknown as { __siriSql?: unknown };
  const real = holder.__siriSql;
  const dead = postgres('postgres://postgres:postgres@127.0.0.1:9/nowhere', {
    max: 1,
    connect_timeout: 2,
    onnotice: () => {},
  });
  const logged: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
    logged.push(parts.map(String).join(' '));
  });
  holder.__siriSql = dead;
  try {
    return { result: await work(), logged };
  } finally {
    holder.__siriSql = real;
    spy.mockRestore();
    await dead.end({ timeout: 1 });
  }
}
