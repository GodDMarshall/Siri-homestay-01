import 'server-only';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { formatDateRange, formatDateTime, todayInTimeZone, type CalendarDate } from '@/lib/dates';
import { requireUnits } from './allocations';
import { InvalidTransitionError, NotFoundError, type FieldErrors } from './errors';
import { findOrCreateParsedGuest, getGuest } from './guests';
import { getProperty } from './property';
import { countEnquiries, selectAuditTrail, selectEnquiries } from './queries';
import { normaliseReference, withUniqueReference } from './references';
import { getReservation, writeReservation } from './reservations';
import { checkEnquiryStay, checkReservationDates, MAX_UNITS_PER_REQUEST } from './rules';
import {
  adminIdOf,
  atomic,
  cleanIpHash,
  pageWindow,
  toPage,
  withTransaction,
  type Db,
  type Tx,
} from './sql';
import {
  canConvertEnquiry,
  canTransitionEnquiry,
  CONVERTIBLE_ENQUIRY_STATUSES,
  ENQUIRY_TRANSITIONS,
  INITIAL_RESERVATION_STATUSES,
  type InitialReservationStatus,
} from './status';
import {
  ENQUIRY_STATUSES,
  type ChannelRef,
  type EnquiryDetail,
  type EnquiryListItem,
  type EnquiryStatus,
  type GuestInput,
  type Page,
  type PageRequest,
  type ReservationDetail,
} from './types';
import {
  calendarDate,
  guestInputSchema,
  optionalText,
  parseInput,
  recordId,
  requiredText,
  throwIfFieldErrors,
  unitIdList,
  wholeNumber,
  wholeNumberOr,
} from './validation';

// Enquiries: requests sent from the website. An enquiry never holds nights. The
// owner answers it and may convert it into a reservation on chosen units.

export const DEFAULT_ENQUIRY_CHANNEL = 'direct_website';
const USER_AGENT_LIMIT = 400;
const MAX_GUESTS = 500;

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export interface CreateEnquiryInput {
  guest: GuestInput;
  checkIn: CalendarDate;
  /** Exclusive: the guest does not sleep that night. */
  checkOut: CalendarDate;
  adults: number;
  /** Defaults to 0. */
  children?: number;
  /** How many villas the guest asks for. Defaults to 1. */
  unitsRequested?: number;
  /** A published room type, when the form offers a choice. */
  roomTypeId?: string | null;
  /** The room-journey page the guest came from, for example `timber-room`. A hint only. */
  preferredRoom?: string | null;
  message?: string | null;
  /** Must be true: the guest agreed to be contacted about this enquiry. */
  consent: boolean;
  /** Defaults to `direct_website`. */
  channelCode?: string;
  /** The browser's User-Agent header; cut to 400 characters. */
  userAgent?: string | null;
}

const blankToUndefined = (value: unknown) =>
  value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value;

const createSchema = z.object({
  guest: guestInputSchema,
  checkIn: calendarDate('a check-in date'),
  checkOut: calendarDate('a check-out date'),
  adults: wholeNumber({
    label: 'the number of adults',
    min: 1,
    max: MAX_GUESTS,
    tooSmall: 'At least one adult is needed.',
  }),
  children: wholeNumberOr(0, { label: 'the number of children', min: 0, max: MAX_GUESTS }),
  unitsRequested: wholeNumberOr(1, {
    label: 'the number of villas',
    min: 1,
    max: MAX_UNITS_PER_REQUEST,
    tooSmall: 'Ask for at least one villa.',
    tooBig: `You can ask for up to ${MAX_UNITS_PER_REQUEST} villas in one enquiry.`,
  }),
  roomTypeId: z.preprocess(blankToUndefined, recordId('a room type').optional()),
  preferredRoom: z.preprocess(
    blankToUndefined,
    z
      .string({ error: 'That room is not known. Go back to the room page and try again.' })
      .trim()
      .max(64, 'That room is not known. Go back to the room page and try again.')
      .regex(
        /^[a-z0-9]+(-[a-z0-9]+)*$/,
        'That room is not known. Go back to the room page and try again.',
      )
      .optional(),
  ),
  message: optionalText({ label: 'your message', max: 2000 }),
  consent: z.literal(true, {
    error: 'Please tick the box to agree to be contacted about this enquiry.',
  }),
  channelCode: z.preprocess(
    blankToUndefined,
    z.string().trim().max(40).default(DEFAULT_ENQUIRY_CHANNEL),
  ),
  userAgent: z
    .preprocess(blankToUndefined, z.string().optional())
    .transform((value) => (value ? value.trim().slice(0, USER_AGENT_LIMIT) : null)),
});

interface EnquiryContext {
  requestableUnits: number;
  channel: (ChannelRef & { isActive: boolean }) | null;
  roomType: { id: string; isPublished: boolean } | null;
}

/**
 * Saves an enquiry inside the caller's transaction, so that the caller can add
 * rows that must be saved with it (the notification outbox, a rate-limit hit).
 * See `createEnquiry`.
 */
export const createEnquiryInTx = atomic(async function createEnquiryInTx(
  tx: Tx,
  input: CreateEnquiryInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<EnquiryDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(createSchema, input);
  const property = await getProperty(tx);
  const roomTypeId = data.roomTypeId ?? null;

  const contextRows = await tx<EnquiryContext[]>`
    select
      (
        select count(*)::int
        from app.units u
        where u.property_id = ${property.id}
          and u.status = 'active'
          ${roomTypeId ? tx`and u.room_type_id = ${roomTypeId}` : tx``}
      ) as "requestableUnits",
      (
        select jsonb_build_object(
          'id', c.id, 'code', c.code, 'name', c.name, 'kind', c.kind, 'isActive', c.is_active
        )
        from app.channels c
        where c.code = ${data.channelCode}
      ) as channel,
      (
        select jsonb_build_object('id', rt.id, 'isPublished', rt.is_published)
        from app.room_types rt
        where rt.id = ${roomTypeId} and rt.property_id = ${property.id}
      ) as "roomType"
  `;
  const context = contextRows[0];
  if (!context) throw new Error('The enquiry settings could not be read.');

  const fieldErrors: FieldErrors = checkEnquiryStay(
    {
      checkIn: data.checkIn,
      checkOut: data.checkOut,
      adults: data.adults,
      children: data.children,
      unitsRequested: data.unitsRequested,
    },
    property,
    { today: todayInTimeZone(property.timezone), requestableUnits: context.requestableUnits },
  );
  if (
    roomTypeId &&
    (!context.roomType || (actor.kind === 'public' && !context.roomType.isPublished))
  ) {
    fieldErrors.roomTypeId = ['That kind of room is not offered at the moment. Choose another.'];
  }
  const channel = context.channel;
  if (!channel || !channel.isActive) {
    fieldErrors.channelCode = ['This enquiry could not be filed. Please phone us instead.'];
  }
  throwIfFieldErrors(fieldErrors);
  if (!channel) throw new NotFoundError('channel', data.channelCode);

  const { guest } = await findOrCreateParsedGuest(tx, data.guest, actor, hash);

  const created = await withUniqueReference(tx, 'enquiry', async (reference, sp) => {
    const rows = await sp<{ id: string }[]>`
      insert into app.enquiries
        (reference, property_id, guest_id, room_type_id, preferred_room, check_in, check_out,
         adults, children, units_requested, message, status, source_channel_id, consent_at,
         ip_hash, user_agent)
      values
        (${reference}, ${property.id}, ${guest.id}, ${roomTypeId}, ${data.preferredRoom ?? null},
         ${data.checkIn}, ${data.checkOut}, ${data.adults}, ${data.children},
         ${data.unitsRequested}, ${data.message}, 'new', ${channel.id}, now(), ${hash},
         ${data.userAgent})
      returning id
    `;
    const row = rows[0];
    if (!row) throw new Error('The enquiry could not be saved.');
    return { id: row.id, reference };
  });

  await recordAudit(tx, {
    actor,
    action: 'enquiry.create',
    entityType: 'enquiry',
    entityId: created.id,
    summary: `Received enquiry ${created.reference} from ${guest.fullName}: ${formatDateRange(data.checkIn, data.checkOut)}, ${data.adults + data.children} guest(s), ${data.unitsRequested} villa(s).`,
    after: {
      reference: created.reference,
      status: 'new',
      checkIn: data.checkIn,
      checkOut: data.checkOut,
      adults: data.adults,
      children: data.children,
      unitsRequested: data.unitsRequested,
      preferredRoom: data.preferredRoom ?? null,
      channel: channel.code,
    },
    ipHash: hash,
  });
  return requireEnquiry(tx, created.id);
});

/**
 * Saves an enquiry from the website. It starts as `new` and never holds
 * nights: whether the dates are free is for the owner to answer.
 *
 * Checked here, with a message per field when a rule is broken:
 * - a name, and a phone number or an email address;
 * - check-in today or later and within the property's booking window;
 * - a stay between the property's shortest and longest number of nights;
 * - at least one adult, and no more guests than one enquiry may cover;
 * - between 1 villa and the number of villas in service;
 * - consent to be contacted.
 *
 * The guest is matched to an existing record only when the contact details
 * given are the ones on that record; otherwise a new guest is created.
 *
 * Not done here, on purpose: rate limiting, the honeypot and fill-time checks,
 * hashing the address, and notifications. Use `createEnquiryInTx` inside
 * `withTransaction` to enqueue notifications in the same transaction.
 *
 * @throws ValidationError
 */
export async function createEnquiry(
  input: CreateEnquiryInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<EnquiryDetail> {
  return withTransaction((tx) => createEnquiryInTx(tx, input, actor, ipHash));
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface ListEnquiriesFilter extends PageRequest {
  /** One status or several. */
  status?: EnquiryStatus | readonly EnquiryStatus[];
  /** Matches the reference, the message and the guest's name, email or phone. */
  search?: string;
  guestId?: string;
  /** Check-in on or after this day. */
  checkInFrom?: CalendarDate;
  /** Check-in before this day (exclusive). */
  checkInTo?: CalendarDate;
  /** Received at or after this instant. */
  receivedFrom?: Date;
  /** Received before this instant. */
  receivedTo?: Date;
}

const listFilterSchema = z.object({
  status: z
    .union([z.enum(ENQUIRY_STATUSES), z.array(z.enum(ENQUIRY_STATUSES))])
    .optional()
    .transform((value) =>
      value === undefined ? undefined : Array.isArray(value) ? value : [value],
    ),
  search: z.string().trim().max(120).optional(),
  guestId: recordId('a guest').optional(),
  checkInFrom: calendarDate('a date').optional(),
  checkInTo: calendarDate('a date').optional(),
  receivedFrom: z.date().optional(),
  receivedTo: z.date().optional(),
});

/**
 * Enquiries that match the filters, newest first, with guest, channel and the
 * reservation made from each. One query per page.
 * @throws ValidationError when a filter value is not valid.
 */
export async function listEnquiries(
  filter: ListEnquiriesFilter = {},
  sql: Db = db(),
): Promise<Page<EnquiryListItem>> {
  const parsed = parseInput(listFilterSchema, filter);
  const window = pageWindow(filter);
  const query = {
    // An empty list of statuses means "no filter", as an unticked filter would.
    statuses: parsed.status?.length ? parsed.status : undefined,
    search: parsed.search || undefined,
    guestId: parsed.guestId,
    checkInFrom: parsed.checkInFrom,
    checkInTo: parsed.checkInTo,
    receivedFrom: parsed.receivedFrom,
    receivedTo: parsed.receivedTo,
  };
  const rows = await selectEnquiries(sql, { ...query, window });
  return toPage(rows, window, () => countEnquiries(sql, query));
}

/** How many enquiries are in each status. One query. */
export async function countEnquiriesByStatus(
  sql: Db = db(),
): Promise<Record<EnquiryStatus, number>> {
  const rows = await sql<{ status: EnquiryStatus; total: number }[]>`
    select e.status, count(*)::int as total from app.enquiries e group by e.status
  `;
  const counts = Object.fromEntries(ENQUIRY_STATUSES.map((status) => [status, 0])) as Record<
    EnquiryStatus,
    number
  >;
  for (const row of rows) counts[row.status] = row.total;
  return counts;
}

async function loadDetail(
  sql: Db,
  where: { id: string } | { reference: string },
): Promise<EnquiryDetail | null> {
  const base = (await selectEnquiries(sql, where))[0];
  if (!base) return null;
  const { totalCount: _totalCount, guest: _guestRef, ...enquiry } = base;

  const [guest, extras, auditTrail] = await Promise.all([
    getGuest(enquiry.guestId, sql),
    sql<{ roomType: EnquiryDetail['roomType']; handledByName: string | null }[]>`
      select
        (
          select jsonb_build_object('id', rt.id, 'code', rt.code, 'name', rt.name)
          from app.room_types rt
          where rt.id = ${enquiry.roomTypeId}
        ) as "roomType",
        (
          select a.display_name from app.admin_users a where a.id = ${enquiry.handledBy}
        ) as "handledByName"
    `,
    selectAuditTrail(sql, 'enquiry', enquiry.id),
  ]);
  return {
    ...enquiry,
    guest,
    roomType: extras[0]?.roomType ?? null,
    handledByName: extras[0]?.handledByName ?? null,
    auditTrail,
  };
}

async function requireEnquiry(sql: Db, enquiryId: string): Promise<EnquiryDetail> {
  const detail = await loadDetail(sql, { id: enquiryId });
  if (!detail) throw new NotFoundError('enquiry', enquiryId);
  return detail;
}

/**
 * An enquiry with its guest, channel, room type, the reservation made from it
 * and its audit trail.
 * @throws NotFoundError
 */
export async function getEnquiry(enquiryId: string, sql: Db = db()): Promise<EnquiryDetail> {
  const id = parseInput(recordId('an enquiry'), enquiryId);
  return requireEnquiry(sql, id);
}

/**
 * The same, looked up by reference as a person would type it (`sh 7k3q9d`).
 * @throws NotFoundError
 */
export async function getEnquiryByReference(
  reference: string,
  sql: Db = db(),
): Promise<EnquiryDetail> {
  const normalised = normaliseReference(String(reference));
  const detail = normalised ? await loadDetail(sql, { reference: normalised }) : null;
  if (!detail) throw new NotFoundError('enquiry', String(reference));
  return detail;
}

// ---------------------------------------------------------------------------
// Status and notes
// ---------------------------------------------------------------------------

interface LockedEnquiry {
  id: string;
  reference: string;
  propertyId: string;
  guestId: string;
  guestName: string;
  status: EnquiryStatus;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  adults: number;
  children: number;
  sourceChannelId: string;
  internalNotes: string | null;
}

async function lockEnquiry(tx: Tx, enquiryId: string): Promise<LockedEnquiry> {
  const id = parseInput(recordId('an enquiry'), enquiryId);
  const rows = await tx<LockedEnquiry[]>`
    select
      e.id,
      e.reference,
      e.property_id as "propertyId",
      e.guest_id as "guestId",
      (select g.full_name from app.guests g where g.id = e.guest_id) as "guestName",
      e.status,
      e.check_in::text as "checkIn",
      e.check_out::text as "checkOut",
      e.adults,
      e.children,
      e.source_channel_id as "sourceChannelId",
      e.internal_notes as "internalNotes"
    from app.enquiries e
    where e.id = ${id}
    for update of e
  `;
  const enquiry = rows[0];
  if (!enquiry) throw new NotFoundError('enquiry', id);
  return enquiry;
}

const statusSchema = z.enum(ENQUIRY_STATUSES, { error: 'Choose a status.' });

export const setEnquiryStatusInTx = atomic(async function setEnquiryStatusInTx(
  tx: Tx,
  enquiryId: string,
  status: EnquiryStatus,
  actor: Actor,
  ipHash?: string | null,
): Promise<EnquiryDetail> {
  const hash = cleanIpHash(ipHash);
  const to = parseInput(statusSchema, status);
  const enquiry = await lockEnquiry(tx, enquiryId);
  const from = enquiry.status;
  if (from === to) return requireEnquiry(tx, enquiry.id);

  if (!canTransitionEnquiry(from, to)) {
    throw new InvalidTransitionError({
      entity: 'enquiry',
      from,
      to,
      allowed: ENQUIRY_TRANSITIONS[from],
      message:
        to === 'converted'
          ? `An enquiry becomes converted when a reservation is made from it. Use "Convert to reservation" for ${enquiry.reference}.`
          : from === 'converted'
            ? `Enquiry ${enquiry.reference} was converted into a reservation and stays that way. Make further changes on the reservation.`
            : undefined,
    });
  }

  const adminId = adminIdOf(actor);
  await tx`
    update app.enquiries
    set status = ${to}, handled_by = coalesce(${adminId}, handled_by), handled_at = now()
    where id = ${enquiry.id}
  `;
  await recordAudit(tx, {
    actor,
    action: 'enquiry.status',
    entityType: 'enquiry',
    entityId: enquiry.id,
    summary: `Changed enquiry ${enquiry.reference} from ${from} to ${to}.`,
    before: { status: from },
    after: { status: to },
    ipHash: hash,
  });
  return requireEnquiry(tx, enquiry.id);
});

/**
 * Moves an enquiry to another status. Allowed moves (`ENQUIRY_TRANSITIONS`):
 *
 *   new       → contacted, declined, spam, closed
 *   contacted → declined, spam, closed
 *   declined  → contacted, closed
 *   spam      → new
 *   closed    → contacted
 *
 * `converted` cannot be set here (use `convertEnquiryToReservation`) and a
 * converted enquiry cannot be moved. Asking for the status the enquiry already
 * has changes nothing and is not an error.
 *
 * @throws NotFoundError, ValidationError, InvalidTransitionError
 */
export async function setEnquiryStatus(
  enquiryId: string,
  status: EnquiryStatus,
  actor: Actor,
  ipHash?: string | null,
): Promise<EnquiryDetail> {
  return withTransaction((tx) => setEnquiryStatusInTx(tx, enquiryId, status, actor, ipHash));
}

const noteSchema = requiredText({ label: 'a note', max: 2000 });

export const addEnquiryNoteInTx = atomic(async function addEnquiryNoteInTx(
  tx: Tx,
  enquiryId: string,
  note: string,
  actor: Actor,
  ipHash?: string | null,
): Promise<EnquiryDetail> {
  const hash = cleanIpHash(ipHash);
  const text = parseInput(z.object({ note: noteSchema }), { note }).note;
  const enquiry = await lockEnquiry(tx, enquiryId);
  const property = await getProperty(tx);

  const line = `${formatDateTime(new Date(), property.timezone)}, ${actor.label}: ${text}`;
  const notes = enquiry.internalNotes ? `${enquiry.internalNotes}\n${line}` : line;
  await tx`update app.enquiries set internal_notes = ${notes} where id = ${enquiry.id}`;
  await recordAudit(tx, {
    actor,
    action: 'enquiry.note',
    entityType: 'enquiry',
    entityId: enquiry.id,
    summary: `Added a note to enquiry ${enquiry.reference}.`,
    after: { note: text },
    ipHash: hash,
  });
  return requireEnquiry(tx, enquiry.id);
});

/**
 * Adds a line to the enquiry's internal notes, stamped with the time at the
 * property and the name of whoever wrote it. Earlier notes are kept. The notes
 * are for the owner only and are never shown to the guest.
 *
 * @throws NotFoundError, ValidationError (under `note`)
 */
export async function addEnquiryNote(
  enquiryId: string,
  note: string,
  actor: Actor,
  ipHash?: string | null,
): Promise<EnquiryDetail> {
  return withTransaction((tx) => addEnquiryNoteInTx(tx, enquiryId, note, actor, ipHash));
}

// ---------------------------------------------------------------------------
// Convert into a reservation
// ---------------------------------------------------------------------------

export interface ConvertEnquiryInput {
  /** The units the owner assigns. */
  unitIds: readonly string[];
  /** The status the reservation starts in. */
  status: InitialReservationStatus;
  /** Total the owner quoted, in paise. A record only. */
  quotedTotalMinor?: number | null;
  notes?: string | null;
  /** Leave out to use the dates of the enquiry; give both to book other dates. */
  checkIn?: CalendarDate;
  checkOut?: CalendarDate;
  /** Leave out to use the numbers of the enquiry. */
  adults?: number;
  children?: number;
}

const convertSchema = z.object({
  unitIds: unitIdList(),
  status: z.enum(INITIAL_RESERVATION_STATUSES, { error: 'Choose tentative or confirmed.' }),
  quotedTotalMinor: wholeNumber({
    label: 'the quoted total',
    min: 0,
    max: 2_147_483_647,
    tooSmall: 'The quoted total cannot be negative.',
    tooBig: 'That amount is too large to record.',
  })
    .nullable()
    .optional(),
  notes: optionalText({ label: 'the notes', max: 4000 }),
  checkIn: calendarDate('a check-in date').optional(),
  checkOut: calendarDate('a check-out date').optional(),
  adults: wholeNumber({
    label: 'the number of adults',
    min: 1,
    max: MAX_GUESTS,
    tooSmall: 'At least one adult is needed.',
  }).optional(),
  children: wholeNumber({ label: 'the number of children', min: 0, max: MAX_GUESTS }).optional(),
});

export interface ConvertEnquiryResult {
  enquiry: EnquiryDetail;
  reservation: ReservationDetail;
}

/**
 * Converts an enquiry inside the caller's transaction. See
 * `convertEnquiryToReservation`. When it throws, the transaction is still
 * usable and the enquiry is unchanged in it.
 */
export const convertEnquiryToReservationInTx = atomic(
  async function convertEnquiryToReservationInTx(
    tx: Tx,
    enquiryId: string,
    input: ConvertEnquiryInput,
    actor: Actor,
    ipHash?: string | null,
  ): Promise<ConvertEnquiryResult> {
    const hash = cleanIpHash(ipHash);
    const data = parseInput(convertSchema, input);
    const enquiry = await lockEnquiry(tx, enquiryId);

    if (!canConvertEnquiry(enquiry.status)) {
      throw new InvalidTransitionError({
        entity: 'enquiry',
        from: enquiry.status,
        to: 'converted',
        allowed: ENQUIRY_TRANSITIONS[enquiry.status],
        message:
          enquiry.status === 'converted'
            ? `Enquiry ${enquiry.reference} has already been converted into a reservation.`
            : `Enquiry ${enquiry.reference} is ${enquiry.status}. Only an enquiry that is ${CONVERTIBLE_ENQUIRY_STATUSES.join(' or ')} can be converted; move it back to "contacted" first.`,
      });
    }

    const property = await getProperty(tx);
    const checkIn = data.checkIn ?? enquiry.checkIn;
    const checkOut = data.checkOut ?? enquiry.checkOut;
    throwIfFieldErrors(
      checkReservationDates({ checkIn, checkOut }, todayInTimeZone(property.timezone)),
    );

    const channelRows = await tx<ChannelRef[]>`
    select c.id, c.code, c.name, c.kind from app.channels c where c.id = ${enquiry.sourceChannelId}
  `;
    const channel = channelRows[0];
    if (!channel) throw new NotFoundError('channel', enquiry.sourceChannelId);
    const units = await requireUnits(tx, data.unitIds, property.id);

    const created = await writeReservation(
      tx,
      {
        propertyId: property.id,
        currency: property.currency,
        guestId: enquiry.guestId,
        guestName: enquiry.guestName,
        enquiryId: enquiry.id,
        units,
        checkIn,
        checkOut,
        adults: data.adults ?? enquiry.adults,
        children: data.children ?? enquiry.children,
        channel,
        externalReference: null,
        externalPayload: null,
        status: data.status,
        quotedTotalMinor: data.quotedTotalMinor ?? null,
        paymentStatus: 'not_requested',
        notes: data.notes,
      },
      actor,
      hash,
    );

    await tx`
    update app.enquiries
    set status = 'converted', handled_by = coalesce(${adminIdOf(actor)}, handled_by),
        handled_at = now()
    where id = ${enquiry.id}
  `;
    await recordAudit(tx, {
      actor,
      action: 'enquiry.convert',
      entityType: 'enquiry',
      entityId: enquiry.id,
      summary: `Converted enquiry ${enquiry.reference} into ${data.status} reservation ${created.reference}.`,
      before: { status: enquiry.status },
      after: { status: 'converted', reservation: created.reference },
      ipHash: hash,
    });

    return {
      enquiry: await requireEnquiry(tx, enquiry.id),
      reservation: await getReservation(created.id, tx),
    };
  },
);

/**
 * Makes a reservation from an enquiry, on the units the owner chose, and marks
 * the enquiry `converted`: both or neither. The reservation takes the guest,
 * the source channel and (unless given here) the dates and guest numbers of
 * the enquiry.
 *
 * Only a `new` or `contacted` enquiry can be converted. If a unit is not free,
 * nothing changes: the enquiry keeps its status and UnitUnavailableError says
 * what is in the way.
 *
 * @throws NotFoundError, ValidationError, InvalidTransitionError, UnitUnavailableError
 */
export async function convertEnquiryToReservation(
  enquiryId: string,
  input: ConvertEnquiryInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ConvertEnquiryResult> {
  return withTransaction((tx) =>
    convertEnquiryToReservationInTx(tx, enquiryId, input, actor, ipHash),
  );
}
