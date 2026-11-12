import 'server-only';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { digitsOf, normaliseEmail, normalisePhone } from './contact';
import { NotFoundError, ValidationError } from './errors';
import { selectEnquiries, selectReservations } from './queries';
import {
  atomic,
  cleanIpHash,
  likePattern,
  pageWindow,
  toPage,
  withTransaction,
  type Db,
  type Tx,
} from './sql';
import type {
  EnquiryListItem,
  FindOrCreateGuestResult,
  Guest,
  GuestInput,
  GuestListItem,
  GuestMatchPolicy,
  Page,
  PageRequest,
  ReservationListItem,
} from './types';
import {
  guestInputSchema,
  optionalEmail,
  optionalPhone,
  parseInput,
  patchText,
  recordId,
  requiredText,
  type ParsedGuestInput,
} from './validation';

// Guests: the people who enquired or stayed. A returning guest is recognised
// by the normal form of their phone number or email address (see contact.ts);
// what they typed is kept beside it for display.

function guestColumns(sql: Db) {
  return sql`
    g.id,
    g.full_name as "fullName",
    g.email,
    g.phone,
    g.email_normalised as "emailNormalised",
    g.phone_normalised as "phoneNormalised",
    g.country,
    g.notes,
    g.created_at as "createdAt",
    g.updated_at as "updatedAt"
  `;
}

/** @throws NotFoundError */
export async function getGuest(guestId: string, sql: Db = db()): Promise<Guest> {
  const id = parseInput(recordId('a guest'), guestId);
  const rows = await sql<Guest[]>`
    select ${guestColumns(sql)} from app.guests g where g.id = ${id}
  `;
  const guest = rows[0];
  if (!guest) throw new NotFoundError('guest', id);
  return guest;
}

// ---------------------------------------------------------------------------
// Find or create
// ---------------------------------------------------------------------------

/**
 * Makes concurrent requests for the same phone number or email address take
 * turns, so that two of them cannot both decide "no such guest" and insert one
 * each. The keys are locked in a fixed order, which rules out a deadlock.
 */
async function lockIdentities(tx: Tx, phone: string | null, email: string | null): Promise<void> {
  const keys = [phone ? `phone:${phone}` : null, email ? `email:${email}` : null]
    .filter((key): key is string => key !== null)
    .sort();
  for (const key of keys) {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`app.guests:${key}`}, 0))`;
  }
}

interface Candidate extends Guest {
  phoneMatches: boolean;
  emailMatches: boolean;
}

function pickExact(candidates: Candidate[], phone: string | null, email: string | null) {
  // The record must hold exactly what was given: the same phone or none, the
  // same email or none. A record with a contact detail the caller did not give
  // is not a match, so nothing on file can reach someone who only knew a part.
  return (
    candidates.find(
      (candidate) =>
        (phone === null ? candidate.phoneNormalised === null : candidate.phoneMatches) &&
        (email === null ? candidate.emailNormalised === null : candidate.emailMatches),
    ) ?? null
  );
}

function pickMerge(candidates: Candidate[]) {
  return (
    candidates.find((candidate) => candidate.phoneMatches && candidate.emailMatches) ??
    candidates.find((candidate) => candidate.phoneMatches) ??
    candidates.find((candidate) => candidate.emailMatches) ??
    null
  );
}

export interface FindOrCreateGuestOptions {
  /**
   * How an existing record is recognised.
   *
   * - `exact`: reuse a record only when it holds exactly the identifiers given
   *   (the same phone number or none, the same email address or none), and
   *   never change the stored record. Anything else creates a new guest. This
   *   is the default for a `public` actor: a stranger who knows someone's phone
   *   number must not be able to attach their own email address to that
   *   person's record, nor have an enquiry filed under a record that holds
   *   contact details they did not give.
   * - `merge`: reuse the record that matches the phone number, or failing that
   *   the email address, and fill in whichever of phone, email and country it
   *   lacks. Stored values are never overwritten. This is the default for
   *   `admin` and `system` actors.
   */
  match?: GuestMatchPolicy;
}

/**
 * Finds the guest these contact details belong to, or creates one, inside the
 * caller's transaction. See `findOrCreateGuest`.
 */
export const findOrCreateGuestInTx = atomic(async function findOrCreateGuestInTx(
  tx: Tx,
  input: GuestInput,
  actor: Actor,
  ipHash?: string | null,
  options: FindOrCreateGuestOptions = {},
): Promise<FindOrCreateGuestResult> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(guestInputSchema, input);
  return findOrCreateParsedGuest(tx, data, actor, hash, options);
});

/** The same, for callers that have already validated the input as part of a larger form. */
export async function findOrCreateParsedGuest(
  tx: Tx,
  data: ParsedGuestInput,
  actor: Actor,
  ipHash: string | null,
  options: FindOrCreateGuestOptions = {},
): Promise<FindOrCreateGuestResult> {
  const policy: GuestMatchPolicy = options.match ?? (actor.kind === 'public' ? 'exact' : 'merge');
  const email = data.email ?? null;
  const phone = data.phone ?? null;
  const emailNormalised = normaliseEmail(email);
  const phoneNormalised = normalisePhone(phone);

  await lockIdentities(tx, phoneNormalised, emailNormalised);

  const candidates = await tx<Candidate[]>`
    select
      ${guestColumns(tx)},
      coalesce(g.phone_normalised = ${phoneNormalised}, false) as "phoneMatches",
      coalesce(g.email_normalised = ${emailNormalised}, false) as "emailMatches"
    from app.guests g
    where g.phone_normalised = ${phoneNormalised} or g.email_normalised = ${emailNormalised}
    order by g.created_at, g.id
    for update of g
  `;

  const match =
    policy === 'exact'
      ? pickExact(candidates, phoneNormalised, emailNormalised)
      : pickMerge(candidates);

  if (!match) {
    const inserted = await tx<Guest[]>`
      insert into app.guests as g
        (full_name, email, phone, email_normalised, phone_normalised, country)
      values
        (${data.fullName}, ${email}, ${phone}, ${emailNormalised}, ${phoneNormalised},
         ${data.country})
      returning ${guestColumns(tx)}
    `;
    const guest = inserted[0];
    if (!guest) throw new Error('The guest could not be saved.');
    await recordAudit(tx, {
      actor,
      action: 'guest.create',
      entityType: 'guest',
      entityId: guest.id,
      summary: `Added guest ${guest.fullName}.`,
      after: {
        fullName: guest.fullName,
        email: guest.email,
        phone: guest.phone,
        country: guest.country,
      },
      ipHash,
    });
    return { guest, created: true, matchedOn: null, filled: [] };
  }

  const { phoneMatches, emailMatches, ...existing } = match;
  const matchedOn = phoneMatches && emailMatches ? 'both' : phoneMatches ? 'phone' : 'email';
  if (policy === 'exact') {
    return { guest: existing, created: false, matchedOn, filled: [] };
  }

  const filled: FindOrCreateGuestResult['filled'] = [];
  const changes: Record<string, string | null> = {};
  const after: Record<string, unknown> = {};
  if (existing.email === null && email !== null) {
    changes.email = email;
    changes.email_normalised = emailNormalised;
    after.email = email;
    filled.push('email');
  }
  if (existing.phone === null && phone !== null) {
    changes.phone = phone;
    changes.phone_normalised = phoneNormalised;
    after.phone = phone;
    filled.push('phone');
  }
  if (existing.country === null && data.country !== null) {
    changes.country = data.country;
    after.country = data.country;
    filled.push('country');
  }
  if (filled.length === 0) {
    return { guest: existing, created: false, matchedOn, filled };
  }

  // No table alias here: postgres.js reads the words before a helper to decide
  // how to expand it, and "as" would make it expand as a column list.
  await tx`update app.guests set ${tx(changes)} where id = ${existing.id}`;
  const guest = await getGuest(existing.id, tx);
  await recordAudit(tx, {
    actor,
    action: 'guest.update',
    entityType: 'guest',
    entityId: guest.id,
    summary: `Added ${filled.join(' and ')} to guest ${guest.fullName}.`,
    before: Object.fromEntries(filled.map((field) => [field, null])),
    after,
    ipHash,
  });
  return { guest, created: false, matchedOn, filled };
}

/**
 * Finds the guest these contact details belong to, or creates one.
 *
 * A guest is recognised by the normal form of the phone number (Indian mobile
 * numbers become `+91…` however they were typed) or the lower-cased email
 * address. How strictly depends on who is asking: see
 * `FindOrCreateGuestOptions.match`. The name alone never identifies anyone, and
 * the stored name is not changed by a match.
 *
 * Safe when called many times at once with the same details: one guest is
 * created and the other calls find it.
 *
 * @throws ValidationError with messages under `fullName`, `email`, `phone`, `country`.
 */
export async function findOrCreateGuest(
  input: GuestInput,
  actor: Actor,
  ipHash?: string | null,
  options: FindOrCreateGuestOptions = {},
): Promise<FindOrCreateGuestResult> {
  return withTransaction((tx) => findOrCreateGuestInTx(tx, input, actor, ipHash, options));
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

/** What `updateGuest` accepts. Fields left out stay as they are; null or blank clears. */
export interface UpdateGuestInput {
  fullName?: string;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  /** The owner's private notes about the guest. */
  notes?: string | null;
}

const updateGuestSchema = z.object({
  fullName: requiredText({ label: 'a name', min: 2, max: 120 }).optional(),
  email: optionalEmail(),
  phone: optionalPhone(),
  country: patchText({ label: 'the country', max: 60 }),
  notes: patchText({ label: 'the notes', max: 4000 }),
});

export const updateGuestInTx = atomic(async function updateGuestInTx(
  tx: Tx,
  guestId: string,
  input: UpdateGuestInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Guest> {
  const hash = cleanIpHash(ipHash);
  const id = parseInput(recordId('a guest'), guestId);
  const data = parseInput(updateGuestSchema, input);
  const given = (key: keyof UpdateGuestInput) => input[key] !== undefined;

  const rows = await tx<Guest[]>`
    select ${guestColumns(tx)} from app.guests g where g.id = ${id} for update
  `;
  const current = rows[0];
  if (!current) throw new NotFoundError('guest', id);

  // In the schema a blank email or phone reads as "not given"; here a field that
  // was passed (as null or blank) means "clear it".
  const next = {
    fullName: data.fullName ?? current.fullName,
    email: given('email') ? (data.email ?? null) : current.email,
    phone: given('phone') ? (data.phone ?? null) : current.phone,
    country: given('country') ? (data.country ?? null) : current.country,
    notes: given('notes') ? (data.notes ?? null) : current.notes,
  };
  if (next.email === null && next.phone === null) {
    throw ValidationError.forField(
      'phone',
      'Keep a phone number or an email address: a guest needs at least one of them.',
    );
  }

  const changes: Record<string, string | null> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of ['fullName', 'email', 'phone', 'country', 'notes'] as const) {
    if (next[key] === current[key]) continue;
    before[key] = current[key];
    after[key] = next[key];
  }
  if (Object.keys(after).length === 0) return current;

  if ('fullName' in after) changes.full_name = next.fullName;
  if ('email' in after) {
    changes.email = next.email;
    changes.email_normalised = normaliseEmail(next.email);
  }
  if ('phone' in after) {
    changes.phone = next.phone;
    changes.phone_normalised = normalisePhone(next.phone);
  }
  if ('country' in after) changes.country = next.country;
  if ('notes' in after) changes.notes = next.notes;

  await tx`update app.guests set ${tx(changes)} where id = ${id}`;
  const guest = await getGuest(id, tx);
  await recordAudit(tx, {
    actor,
    action: 'guest.update',
    entityType: 'guest',
    entityId: id,
    summary: `Changed guest ${guest.fullName}: ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });
  return guest;
});

/**
 * Changes a guest's name, contact details, country or notes. Only the fields
 * given are changed; the normal forms used for matching follow automatically.
 * @throws NotFoundError, ValidationError
 */
export async function updateGuest(
  guestId: string,
  input: UpdateGuestInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Guest> {
  return withTransaction((tx) => updateGuestInTx(tx, guestId, input, actor, ipHash));
}

// ---------------------------------------------------------------------------
// List and history
// ---------------------------------------------------------------------------

export interface ListGuestsFilter extends PageRequest {
  /** Matches the name, the email address and the phone number (digits in any spacing). */
  search?: string;
}

/**
 * Guests, by name, with how many enquiries and reservations each has and the
 * check-in of their latest stay. One query per page.
 */
export async function listGuests(
  filter: ListGuestsFilter = {},
  sql: Db = db(),
): Promise<Page<GuestListItem>> {
  const window = pageWindow(filter);
  const search = filter.search?.trim() ?? '';
  const pattern = search ? likePattern(search) : null;
  const digits = digitsOf(search);
  const conditions = pattern
    ? sql`and (
        g.full_name ilike ${pattern}
        or g.email ilike ${pattern}
        or g.phone ilike ${pattern}
        ${digits.length >= 4 ? sql`or g.phone_normalised like ${`%${digits}%`}` : sql``}
      )`
    : sql``;

  const rows = await sql<(GuestListItem & { totalCount: number })[]>`
    select
      ${guestColumns(sql)},
      (select count(*)::int from app.enquiries e where e.guest_id = g.id) as "enquiryCount",
      (select count(*)::int from app.reservations r where r.guest_id = g.id)
        as "reservationCount",
      (select max(r.check_in)::text from app.reservations r
        where r.guest_id = g.id and r.status not in ('cancelled', 'no_show'))
        as "lastStayCheckIn",
      (count(*) over ())::int as "totalCount"
    from app.guests g
    where true ${conditions}
    order by lower(g.full_name), g.created_at, g.id
    limit ${window.pageSize} offset ${window.offset}
  `;
  return toPage(rows, window, async () => {
    const counted = await sql<{ total: number }[]>`
      select count(*)::int as total from app.guests g where true ${conditions}
    `;
    return counted[0]?.total ?? 0;
  });
}

export interface GuestHistory {
  guest: Guest;
  /** Newest first. */
  enquiries: EnquiryListItem[];
  /** Latest check-in first. */
  reservations: ReservationListItem[];
}

const HISTORY_LIMIT = 200;

/**
 * A guest with everything they have asked for and booked.
 * @throws NotFoundError
 */
export async function getGuestHistory(guestId: string, sql: Db = db()): Promise<GuestHistory> {
  const guest = await getGuest(guestId, sql);
  const [enquiryRows, reservationRows] = await Promise.all([
    selectEnquiries(sql, { guestId: guest.id, limit: HISTORY_LIMIT }),
    selectReservations(sql, {
      guestId: guest.id,
      order: 'check_in_desc',
      limit: HISTORY_LIMIT,
    }),
  ]);
  return {
    guest,
    enquiries: enquiryRows.map(({ totalCount: _total, ...enquiry }) => enquiry),
    reservations: reservationRows.map(({ totalCount: _total, ...reservation }) => reservation),
  };
}
