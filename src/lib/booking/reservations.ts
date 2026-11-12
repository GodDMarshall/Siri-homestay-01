import 'server-only';
import type postgres from 'postgres';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import {
  compareDates,
  formatDate,
  formatDateRange,
  todayInTimeZone,
  type CalendarDate,
} from '@/lib/dates';
import { holdUnits, inLockOrder, requireInService, requireUnits } from './allocations';
import { ConflictError, InvalidTransitionError, NotFoundError, ValidationError } from './errors';
import { findOrCreateParsedGuest, getGuest } from './guests';
import { getProperty } from './property';
import {
  countReservations,
  selectAuditTrail,
  selectReservations,
  type ReservationOrder,
} from './queries';
import { normaliseReference, withUniqueReference } from './references';
import { checkReservationDates } from './rules';
import {
  adminIdOf,
  atomic,
  cleanIpHash,
  isPgError,
  pageWindow,
  PG,
  toPage,
  withSavepoint,
  withTransaction,
  type Db,
  type Tx,
} from './sql';
import {
  canTransitionReservation,
  HOLDING_RESERVATION_STATUSES,
  INITIAL_RESERVATION_STATUSES,
  isReservationEditable,
  REOPEN_RESERVATION_STATUSES,
  RESERVATION_TRANSITIONS,
  reservationHoldsNights,
  type InitialReservationStatus,
  type ReopenReservationStatus,
} from './status';
import {
  PAYMENT_STATUSES,
  RESERVATION_STATUSES,
  type ChannelRef,
  type DateRange,
  type EnquiryRef,
  type GuestInput,
  type Page,
  type PageRequest,
  type PaymentStatus,
  type ReservationAllocation,
  type ReservationDetail,
  type ReservationListItem,
  type ReservationStatus,
  type Unit,
  type UnitRef,
} from './types';
import {
  calendarDate,
  guestInputSchema,
  mergeFieldErrors,
  optionalText,
  parseInput,
  patchText,
  recordId,
  throwIfFieldErrors,
  unitIdList,
  wholeNumber,
} from './validation';

// Reservations: stays the owner has entered or accepted. A reservation holds
// its nights through one row of app.stay_allocations per unit, written in the
// same transaction as the reservation itself. Whether the nights can be held is
// decided by the database at that moment (see allocations.ts), so two people
// saving the same villa for the same nights cannot both succeed.

const EXTERNAL_REFERENCE_CONSTRAINT = 'reservations_channel_external_reference_key';
const MAX_GUESTS = 500;
/** `quoted_total_minor` is an integer column: about Rs 2.1 crore at most. */
const MAX_AMOUNT_MINOR = 2_147_483_647;
/** Largest external payload kept with a reservation, as JSON text. */
const MAX_EXTERNAL_PAYLOAD_LENGTH = 200_000;

/**
 * The value to store in `external_payload`: null for none, otherwise what
 * survives a round trip through JSON (so exactly what jsonb will hold).
 */
function toExternalPayload(value: unknown): postgres.JSONValue | null {
  if (value === undefined || value === null) return null;
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    text = undefined;
  }
  if (text === undefined) {
    throw ValidationError.forField(
      'externalPayload',
      'The record from the source channel could not be stored: it is not plain data.',
    );
  }
  if (text.length > MAX_EXTERNAL_PAYLOAD_LENGTH) {
    throw ValidationError.forField(
      'externalPayload',
      'The record from the source channel is too large to keep with the reservation.',
    );
  }
  return JSON.parse(text) as postgres.JSONValue;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface ListReservationsFilter extends PageRequest {
  /** One status or several. */
  status?: ReservationStatus | readonly ReservationStatus[];
  /**
   * Stays that hold at least one night in the half-open range `from` to `to`.
   * Either end may be left out.
   */
  from?: CalendarDate;
  to?: CalendarDate;
  /** Source channel code, for example `phone` or `direct_website`. */
  channelCode?: string;
  /** Matches the reference, the external reference and the guest's name, email or phone. */
  search?: string;
  guestId?: string;
  unitId?: string;
  /** Defaults to `check_in_asc`. */
  order?: ReservationOrder;
}

const statusList = z
  .union([z.enum(RESERVATION_STATUSES), z.array(z.enum(RESERVATION_STATUSES))])
  .optional()
  .transform((value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]));

const listFilterSchema = z.object({
  status: statusList,
  from: calendarDate('a start date').optional(),
  to: calendarDate('an end date').optional(),
  channelCode: z.string().trim().max(40).optional(),
  search: z.string().trim().max(120).optional(),
  guestId: recordId('a guest').optional(),
  unitId: recordId('a unit').optional(),
  order: z.enum(['check_in_asc', 'check_in_desc', 'created_desc']).optional(),
});

/**
 * Reservations that match the filters, with guest, channel and units, one
 * query per page.
 * @throws ValidationError when a filter value is not valid.
 */
export async function listReservations(
  filter: ListReservationsFilter = {},
  sql: Db = db(),
): Promise<Page<ReservationListItem>> {
  const parsed = parseInput(listFilterSchema, filter);
  const window = pageWindow(filter);
  const query = {
    // An empty list of statuses means "no filter", as an unticked filter would.
    statuses: parsed.status?.length ? parsed.status : undefined,
    staysFrom: parsed.from,
    staysTo: parsed.to,
    channelCode: parsed.channelCode || undefined,
    search: parsed.search || undefined,
    guestId: parsed.guestId,
    unitId: parsed.unitId,
    order: parsed.order,
  };
  const rows = await selectReservations(sql, { ...query, window });
  return toPage(rows, window, () => countReservations(sql, query));
}

async function loadDetail(
  sql: Db,
  where:
    { id: string } | { reference: string } | { channelCode: string; externalReference: string },
) {
  const base = (await selectReservations(sql, where))[0];
  if (!base) return null;
  const { totalCount: _totalCount, guest: _guestRef, ...reservation } = base;

  const [guest, extras, auditTrail] = await Promise.all([
    getGuest(reservation.guestId, sql),
    sql<
      {
        allocations: ReservationAllocation[];
        enquiry: EnquiryRef | null;
        externalPayload: unknown;
      }[]
    >`
      select
        coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', a.id,
              'unit', jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name),
              'startsOn', a.starts_on,
              'endsOn', a.ends_on,
              'isActive', a.is_active
            )
            order by u.sort_order, u.name, u.code, a.starts_on
          )
          from app.stay_allocations a
          join app.units u on u.id = a.unit_id
          where a.reservation_id = ${reservation.id}
        ), '[]'::jsonb) as allocations,
        (
          select jsonb_build_object('id', e.id, 'reference', e.reference, 'status', e.status)
          from app.enquiries e
          where e.id = ${reservation.enquiryId}
        ) as enquiry,
        (
          select r.external_payload from app.reservations r where r.id = ${reservation.id}
        ) as "externalPayload"
    `,
    selectAuditTrail(sql, 'reservation', reservation.id),
  ]);
  const detail: ReservationDetail = {
    ...reservation,
    guest,
    allocations: extras[0]?.allocations ?? [],
    enquiry: extras[0]?.enquiry ?? null,
    externalPayload: extras[0]?.externalPayload ?? null,
    auditTrail,
  };
  return detail;
}

/**
 * A reservation with its guest, units, allocations, channel, the enquiry it
 * came from and its audit trail.
 * @throws NotFoundError
 */
export async function getReservation(
  reservationId: string,
  sql: Db = db(),
): Promise<ReservationDetail> {
  const id = parseInput(recordId('a reservation'), reservationId);
  const detail = await loadDetail(sql, { id });
  if (!detail) throw new NotFoundError('reservation', id);
  return detail;
}

/**
 * The same, looked up by reference as a person would type it (`sr 4m8t2x`).
 * @throws NotFoundError
 */
export async function getReservationByReference(
  reference: string,
  sql: Db = db(),
): Promise<ReservationDetail> {
  const normalised = normaliseReference(String(reference));
  const detail = normalised ? await loadDetail(sql, { reference: normalised }) : null;
  if (!detail) throw new NotFoundError('reservation', String(reference));
  return detail;
}

/**
 * The reservation that records a booking made on a source channel, looked up
 * by the channel's own identifier for it, or null when there is none. This is
 * the lookup an import needs before it decides to create or update: the pair
 * is unique in the database.
 */
export async function findReservationByExternalReference(
  channelCode: string,
  externalReference: string,
  sql: Db = db(),
): Promise<ReservationDetail | null> {
  const key = parseInput(
    z.object({
      channelCode: channelCodeField,
      externalReference: z.string().trim().min(1).max(120),
    }),
    { channelCode, externalReference },
  );
  return loadDetail(sql, key);
}

/**
 * Stays that begin on `date` and hold their nights (tentative, confirmed,
 * checked in or checked out), in the order they were entered.
 */
export async function listArrivals(
  date: CalendarDate,
  sql: Db = db(),
): Promise<ReservationListItem[]> {
  const day = parseInput(calendarDate('a date'), date);
  const rows = await selectReservations(sql, {
    checkInOn: day,
    statuses: HOLDING_RESERVATION_STATUSES,
  });
  return rows.map(({ totalCount: _totalCount, ...item }) => item);
}

/** Stays that end on `date` and hold their nights. */
export async function listDepartures(
  date: CalendarDate,
  sql: Db = db(),
): Promise<ReservationListItem[]> {
  const day = parseInput(calendarDate('a date'), date);
  const rows = await selectReservations(sql, {
    checkOutOn: day,
    statuses: HOLDING_RESERVATION_STATUSES,
    order: 'check_in_asc',
  });
  return rows.map(({ totalCount: _totalCount, ...item }) => item);
}

// ---------------------------------------------------------------------------
// Shared pieces of the write path
// ---------------------------------------------------------------------------

interface LockedReservation {
  id: string;
  reference: string;
  propertyId: string;
  guestId: string;
  status: ReservationStatus;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  adults: number;
  children: number;
  sourceChannelId: string;
  externalReference: string | null;
  quotedTotalMinor: number | null;
  paymentStatus: PaymentStatus;
  notes: string | null;
  cancellationReason: string | null;
}

/**
 * Reads the reservation and locks its row until the transaction ends. Every
 * change starts here, so two changes to one reservation run one after the
 * other, and the row is always locked before its allocations are touched (the
 * order the database's own triggers use).
 */
async function lockReservation(tx: Tx, reservationId: string): Promise<LockedReservation> {
  const id = parseInput(recordId('a reservation'), reservationId);
  const rows = await tx<LockedReservation[]>`
    select
      r.id,
      r.reference,
      r.property_id as "propertyId",
      r.guest_id as "guestId",
      r.status,
      r.check_in::text as "checkIn",
      r.check_out::text as "checkOut",
      r.adults,
      r.children,
      r.source_channel_id as "sourceChannelId",
      r.external_reference as "externalReference",
      r.quoted_total_minor as "quotedTotalMinor",
      r.payment_status as "paymentStatus",
      r.notes,
      r.cancellation_reason as "cancellationReason"
    from app.reservations r
    where r.id = ${id}
    for update
  `;
  const reservation = rows[0];
  if (!reservation) throw new NotFoundError('reservation', id);
  return reservation;
}

interface AllocationRow {
  id: string;
  unit: UnitRef;
  startsOn: CalendarDate;
  endsOn: CalendarDate;
  isActive: boolean;
}

async function allocationsOf(tx: Tx, reservationId: string): Promise<AllocationRow[]> {
  return tx<AllocationRow[]>`
    select
      a.id,
      jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name) as unit,
      a.starts_on::text as "startsOn",
      a.ends_on::text as "endsOn",
      a.is_active as "isActive"
    from app.stay_allocations a
    join app.units u on u.id = a.unit_id
    where a.reservation_id = ${reservationId}
    order by u.sort_order, u.name, u.code, a.starts_on
  `;
}

/**
 * This API always gives a reservation one allocation per unit for the whole
 * stay. The database also allows a unit to be held for part of a stay (a guest
 * who changes villa midway); nothing here creates that, and the functions that
 * move allocations refuse to guess what should happen to such a reservation.
 */
function requireWholeStayAllocations(
  reservation: LockedReservation,
  allocations: readonly AllocationRow[],
): void {
  const units = new Set(allocations.map((allocation) => allocation.unit.id));
  const whole = allocations.every(
    (allocation) =>
      allocation.startsOn === reservation.checkIn && allocation.endsOn === reservation.checkOut,
  );
  if (units.size !== allocations.length || !whole) {
    throw new ConflictError(
      'reservation_has_split_allocations',
      `Reservation ${reservation.reference} holds a villa for part of its stay only, so it cannot be changed here. Cancel it and enter the stay again.`,
      { reference: reservation.reference },
    );
  }
}

function requireEditable(reservation: LockedReservation, what: string): void {
  if (!isReservationEditable(reservation.status)) {
    throw new ConflictError(
      'reservation_not_editable',
      `Reservation ${reservation.reference} is ${reservation.status.replace('_', ' ')}, so ${what} can no longer be changed.`,
      { reference: reservation.reference, status: reservation.status },
    );
  }
}

async function findChannel(
  tx: Tx,
  code: string,
): Promise<(ChannelRef & { isActive: boolean }) | null> {
  const rows = await tx<(ChannelRef & { isActive: boolean })[]>`
    select c.id, c.code, c.name, c.kind, c.is_active as "isActive"
    from app.channels c
    where c.code = ${code}
  `;
  return rows[0] ?? null;
}

function unitNames(units: readonly UnitRef[]): string {
  return units.map((unit) => unit.name).join(', ');
}

async function requireDetail(tx: Tx, reservationId: string): Promise<ReservationDetail> {
  const detail = await loadDetail(tx, { id: reservationId });
  if (!detail) throw new NotFoundError('reservation', reservationId);
  return detail;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export interface CreateReservationInput {
  /** An existing guest. Give this or `guest`, not both. */
  guestId?: string;
  /** A guest typed in with the reservation: found by phone or email, or created. */
  guest?: GuestInput;
  /** One or more units, each held for the whole stay. */
  unitIds: readonly string[];
  checkIn: CalendarDate;
  /** Exclusive: the guest does not sleep that night. */
  checkOut: CalendarDate;
  adults: number;
  /** Defaults to 0. */
  children?: number;
  /** Where the booking came from: `phone`, `whatsapp`, `walk_in`, `direct_website`, `airbnb`, ... */
  channelCode: string;
  /** The booking's identifier on the source channel, if it has one. Unique per channel. */
  externalReference?: string | null;
  /**
   * The source channel's own record of the booking, kept as received (any JSON
   * value, up to 200,000 characters as text). For imports; leave out for a
   * booking entered by hand.
   */
  externalPayload?: unknown;
  /** Defaults to `tentative`. */
  status?: InitialReservationStatus;
  /** Total the owner quoted, in paise. A record only: nothing is collected. */
  quotedTotalMinor?: number | null;
  /** Defaults to `not_requested`. A record only. */
  paymentStatus?: PaymentStatus;
  notes?: string | null;
}

const adultsField = wholeNumber({
  label: 'the number of adults',
  min: 1,
  max: MAX_GUESTS,
  tooSmall: 'At least one adult is needed.',
});
const childrenField = wholeNumber({ label: 'the number of children', min: 0, max: MAX_GUESTS });
const quotedTotalField = wholeNumber({
  label: 'the quoted total',
  min: 0,
  max: MAX_AMOUNT_MINOR,
  tooSmall: 'The quoted total cannot be negative.',
  tooBig: 'That amount is too large to record.',
});
const channelCodeField = z
  .string({ error: 'Choose where the booking came from.' })
  .trim()
  .min(1, 'Choose where the booking came from.')
  .max(40, 'Choose where the booking came from.');
const initialStatusField = z.enum(INITIAL_RESERVATION_STATUSES, {
  error: 'Choose tentative or confirmed.',
});
const paymentStatusField = z.enum(PAYMENT_STATUSES, { error: 'Choose a payment status.' });

const createSchema = z
  .object({
    guestId: recordId('a guest').optional(),
    guest: guestInputSchema.optional(),
    unitIds: unitIdList(),
    checkIn: calendarDate('a check-in date'),
    checkOut: calendarDate('a check-out date'),
    adults: adultsField,
    children: childrenField.optional(),
    channelCode: channelCodeField,
    externalReference: optionalText({ label: 'the external reference', max: 120 }),
    externalPayload: z.unknown().optional(),
    status: initialStatusField.optional(),
    quotedTotalMinor: quotedTotalField.nullable().optional(),
    paymentStatus: paymentStatusField.optional(),
    notes: optionalText({ label: 'the notes', max: 4000 }),
  })
  .superRefine((value, context) => {
    if (value.guestId === undefined && value.guest === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['guest'],
        message: 'Choose an existing guest or enter the details of a new one.',
      });
    }
    if (value.guestId !== undefined && value.guest !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['guest'],
        message: 'Give either an existing guest or new guest details, not both.',
      });
    }
  });

/** Everything needed to write a reservation, already validated and resolved. */
export interface ReservationDraft {
  propertyId: string;
  currency: string;
  guestId: string;
  guestName: string;
  enquiryId: string | null;
  units: readonly Unit[];
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  adults: number;
  children: number;
  channel: ChannelRef;
  externalReference: string | null;
  externalPayload: postgres.JSONValue | null;
  status: InitialReservationStatus;
  quotedTotalMinor: number | null;
  paymentStatus: PaymentStatus;
  notes: string | null;
}

/**
 * Writes the reservation row, its allocations and the audit entry. Shared by
 * `createReservation` and enquiry conversion; not part of the public API.
 * Returns the id of the new reservation.
 */
export async function writeReservation(
  tx: Tx,
  draft: ReservationDraft,
  actor: Actor,
  ipHash: string | null,
): Promise<{ id: string; reference: string }> {
  const range: DateRange = { startsOn: draft.checkIn, endsOn: draft.checkOut };
  requireInService(draft.units, range);
  const createdBy = adminIdOf(actor);

  let created: { id: string; reference: string };
  try {
    created = await withUniqueReference(tx, 'reservation', async (reference, sp) => {
      const rows = await sp<{ id: string }[]>`
        insert into app.reservations
          (reference, property_id, guest_id, enquiry_id, status, check_in, check_out, adults,
           children, source_channel_id, external_reference, external_payload,
           quoted_total_minor, currency, payment_status, notes, created_by)
        values
          (${reference}, ${draft.propertyId}, ${draft.guestId}, ${draft.enquiryId},
           ${draft.status}, ${draft.checkIn}, ${draft.checkOut}, ${draft.adults},
           ${draft.children}, ${draft.channel.id}, ${draft.externalReference},
           ${draft.externalPayload === null ? null : sp.json(draft.externalPayload)},
           ${draft.quotedTotalMinor}, ${draft.currency}, ${draft.paymentStatus}, ${draft.notes},
           ${createdBy})
        returning id
      `;
      const row = rows[0];
      if (!row) throw new Error('The reservation could not be saved.');
      return { id: row.id, reference };
    });
  } catch (error) {
    if (isPgError(error, PG.uniqueViolation, EXTERNAL_REFERENCE_CONSTRAINT)) {
      throw ValidationError.forField(
        'externalReference',
        `A reservation from ${draft.channel.name} with the reference "${draft.externalReference}" already exists. Open that one instead, or check the reference.`,
      );
    }
    throw error;
  }

  const unitById = new Map(draft.units.map((unit) => [unit.id, unit]));
  const rows = inLockOrder(draft.units.map((unit) => unit.id)).map((unitId) => ({
    unit_id: unitId,
    kind: 'reservation',
    reservation_id: created.id,
    starts_on: draft.checkIn,
    ends_on: draft.checkOut,
    is_active: true,
    created_by: createdBy,
  }));
  await holdUnits(tx, { units: draft.units, range, excludeReservationId: created.id }, (sp) =>
    sp`
      insert into app.stay_allocations
        ${sp(rows, 'unit_id', 'kind', 'reservation_id', 'starts_on', 'ends_on', 'is_active', 'created_by')}
    `.then(() => undefined),
  );

  await recordAudit(tx, {
    actor,
    action: 'reservation.create',
    entityType: 'reservation',
    entityId: created.id,
    summary: `Created ${draft.status} reservation ${created.reference} for ${draft.guestName}: ${unitNames(draft.units)}, ${formatDateRange(draft.checkIn, draft.checkOut)}.`,
    after: {
      reference: created.reference,
      status: draft.status,
      checkIn: draft.checkIn,
      checkOut: draft.checkOut,
      units: rows.map((row) => unitById.get(row.unit_id)?.code ?? row.unit_id),
      guest: draft.guestName,
      adults: draft.adults,
      children: draft.children,
      channel: draft.channel.code,
      externalReference: draft.externalReference,
      hasExternalPayload: draft.externalPayload !== null,
      quotedTotalMinor: draft.quotedTotalMinor,
      paymentStatus: draft.paymentStatus,
    },
    ipHash,
  });
  return created;
}

/**
 * Creates a reservation inside the caller's transaction, for example together
 * with a row in the notification outbox. See `createReservation`.
 *
 * Like every `...InTx` function it is all-or-nothing on its own: when it
 * throws (UnitUnavailableError, say), nothing of the reservation or of a guest
 * created for it remains, and the caller's transaction is still usable.
 */
export const createReservationInTx = atomic(async function createReservationInTx(
  tx: Tx,
  input: CreateReservationInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(createSchema, input);
  const externalPayload = toExternalPayload(data.externalPayload);
  const property = await getProperty(tx);
  const today = todayInTimeZone(property.timezone);

  const fieldErrors = checkReservationDates(data, today);
  const channel = await findChannel(tx, data.channelCode);
  if (!channel || !channel.isActive) {
    mergeFieldErrors(fieldErrors, {
      channelCode: ['Choose where the booking came from.'],
    });
  }
  throwIfFieldErrors(fieldErrors);
  if (!channel) throw new NotFoundError('channel', data.channelCode);

  const units = await requireUnits(tx, data.unitIds, property.id);

  let guestId: string;
  let guestName: string;
  if (data.guest) {
    const found = await findOrCreateParsedGuest(tx, data.guest, actor, hash);
    guestId = found.guest.id;
    guestName = found.guest.fullName;
  } else {
    const rows = await tx<{ id: string; fullName: string }[]>`
      select g.id, g.full_name as "fullName" from app.guests g where g.id = ${data.guestId ?? null}
    `;
    const guest = rows[0];
    if (!guest) {
      throw ValidationError.forField(
        'guestId',
        'That guest no longer exists. Choose another guest or enter the details again.',
      );
    }
    guestId = guest.id;
    guestName = guest.fullName;
  }

  const created = await writeReservation(
    tx,
    {
      propertyId: property.id,
      currency: property.currency,
      guestId,
      guestName,
      enquiryId: null,
      units,
      checkIn: data.checkIn,
      checkOut: data.checkOut,
      adults: data.adults,
      children: data.children ?? 0,
      channel: { id: channel.id, code: channel.code, name: channel.name, kind: channel.kind },
      externalReference: data.externalReference,
      externalPayload,
      status: data.status ?? 'tentative',
      quotedTotalMinor: data.quotedTotalMinor ?? null,
      paymentStatus: data.paymentStatus ?? 'not_requested',
      notes: data.notes,
    },
    actor,
    hash,
  );
  return requireDetail(tx, created.id);
});

/**
 * Enters a stay: the reservation and one allocation per unit, all or nothing.
 *
 * The guest is either an existing one (`guestId`) or typed in (`guest`), in
 * which case a returning guest is recognised by phone or email. Past dates are
 * accepted, because a walk-in still has to be recorded the next morning.
 *
 * If any of the units is already held on any of the nights, by a reservation,
 * a block or an external hold, nothing is saved and UnitUnavailableError says
 * which unit, which nights and what holds them. That stays true when two
 * people save at the same instant: exactly one of them succeeds.
 *
 * @throws ValidationError, UnitUnavailableError
 */
export async function createReservation(
  input: CreateReservationInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) => createReservationInTx(tx, input, actor, ipHash));
}

// ---------------------------------------------------------------------------
// Change dates
// ---------------------------------------------------------------------------

export interface ChangeReservationDatesInput {
  checkIn: CalendarDate;
  checkOut: CalendarDate;
}

const datesSchema = z.object({
  checkIn: calendarDate('a check-in date'),
  checkOut: calendarDate('a check-out date'),
});

export const changeReservationDatesInTx = atomic(async function changeReservationDatesInTx(
  tx: Tx,
  reservationId: string,
  input: ChangeReservationDatesInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(datesSchema, input);
  const reservation = await lockReservation(tx, reservationId);
  requireEditable(reservation, 'its dates');

  const property = await getProperty(tx);
  throwIfFieldErrors(checkReservationDates(data, todayInTimeZone(property.timezone)));
  if (data.checkIn === reservation.checkIn && data.checkOut === reservation.checkOut) {
    return requireDetail(tx, reservation.id);
  }

  const allocations = await allocationsOf(tx, reservation.id);
  requireWholeStayAllocations(reservation, allocations);
  const units = allocations.map((allocation) => allocation.unit);
  const range: DateRange = { startsOn: data.checkIn, endsOn: data.checkOut };

  // The reservation row first, then its allocations: the database checks that
  // an allocation lies within its reservation's dates when the allocation is
  // written. Both statements stand or fall together inside the savepoint.
  await holdUnits(tx, { units, range, excludeReservationId: reservation.id }, async (sp) => {
    await sp`
      update app.reservations
      set check_in = ${data.checkIn}, check_out = ${data.checkOut}
      where id = ${reservation.id}
    `;
    await sp`
      update app.stay_allocations
      set starts_on = ${data.checkIn}, ends_on = ${data.checkOut}
      where reservation_id = ${reservation.id}
    `;
  });

  await recordAudit(tx, {
    actor,
    action: 'reservation.dates',
    entityType: 'reservation',
    entityId: reservation.id,
    summary: `Moved reservation ${reservation.reference} from ${formatDateRange(reservation.checkIn, reservation.checkOut)} to ${formatDateRange(data.checkIn, data.checkOut)}.`,
    before: { checkIn: reservation.checkIn, checkOut: reservation.checkOut },
    after: { checkIn: data.checkIn, checkOut: data.checkOut },
    ipHash: hash,
  });
  return requireDetail(tx, reservation.id);
});

/**
 * Moves a reservation to other dates, keeping its units. All of its units must
 * be free for the new nights (its own current nights do not count against it);
 * otherwise nothing changes and UnitUnavailableError says what is in the way.
 *
 * Allowed while the reservation is tentative, confirmed or checked in.
 *
 * @throws NotFoundError, ValidationError, ConflictError, UnitUnavailableError
 */
export async function changeReservationDates(
  reservationId: string,
  input: ChangeReservationDatesInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) =>
    changeReservationDatesInTx(tx, reservationId, input, actor, ipHash),
  );
}

// ---------------------------------------------------------------------------
// Change units
// ---------------------------------------------------------------------------

export interface ChangeReservationUnitsInput {
  /** The complete new set of units: the reservation ends up holding exactly these. */
  unitIds: readonly string[];
}

const unitsSchema = z.object({ unitIds: unitIdList() });

export const changeReservationUnitsInTx = atomic(async function changeReservationUnitsInTx(
  tx: Tx,
  reservationId: string,
  input: ChangeReservationUnitsInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(unitsSchema, input);
  const reservation = await lockReservation(tx, reservationId);
  requireEditable(reservation, 'its villas');

  const wanted = await requireUnits(tx, data.unitIds, reservation.propertyId);
  const allocations = await allocationsOf(tx, reservation.id);
  requireWholeStayAllocations(reservation, allocations);

  const currentIds = new Set(allocations.map((allocation) => allocation.unit.id));
  const wantedIds = new Set(wanted.map((unit) => unit.id));
  const added = wanted.filter((unit) => !currentIds.has(unit.id));
  const removed = allocations.filter((allocation) => !wantedIds.has(allocation.unit.id));
  if (added.length === 0 && removed.length === 0) {
    return requireDetail(tx, reservation.id);
  }

  const range: DateRange = { startsOn: reservation.checkIn, endsOn: reservation.checkOut };
  // A unit the reservation already holds may have gone out of service since; it
  // keeps its nights. Only units that are being added must be in service.
  requireInService(added, range);

  const createdBy = adminIdOf(actor);
  const rows = inLockOrder(added.map((unit) => unit.id)).map((unitId) => ({
    unit_id: unitId,
    kind: 'reservation',
    reservation_id: reservation.id,
    starts_on: reservation.checkIn,
    ends_on: reservation.checkOut,
    is_active: true,
    created_by: createdBy,
  }));
  await holdUnits(tx, { units: added, range, excludeReservationId: reservation.id }, async (sp) => {
    if (removed.length > 0) {
      await sp`
        delete from app.stay_allocations
        where id = any(${removed.map((allocation) => allocation.id)})
      `;
    }
    if (rows.length > 0) {
      await sp`
        insert into app.stay_allocations
          ${sp(rows, 'unit_id', 'kind', 'reservation_id', 'starts_on', 'ends_on', 'is_active', 'created_by')}
      `;
    }
  });

  const beforeUnits = allocations.map((allocation) => allocation.unit);
  await recordAudit(tx, {
    actor,
    action: 'reservation.units',
    entityType: 'reservation',
    entityId: reservation.id,
    summary: `Changed the villas of reservation ${reservation.reference} from ${unitNames(beforeUnits)} to ${unitNames(wanted)}.`,
    before: { units: beforeUnits.map((unit) => unit.code) },
    after: { units: wanted.map((unit) => unit.code) },
    ipHash: hash,
  });
  return requireDetail(tx, reservation.id);
});

/**
 * Gives a reservation a new set of units for the same dates: units no longer
 * wanted are released and new ones are held, all or nothing. If a new unit is
 * not free, nothing changes and UnitUnavailableError says what is in the way.
 *
 * Allowed while the reservation is tentative, confirmed or checked in.
 *
 * @throws NotFoundError, ValidationError, ConflictError, UnitUnavailableError
 */
export async function changeReservationUnits(
  reservationId: string,
  input: ChangeReservationUnitsInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) =>
    changeReservationUnitsInTx(tx, reservationId, input, actor, ipHash),
  );
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export interface SetReservationStatusInput {
  status: ReservationStatus;
  /** Why, in a few words. Required when cancelling. */
  reason?: string | null;
}

const statusSchema = z.object({
  status: z.enum(RESERVATION_STATUSES, { error: 'Choose a status.' }),
  reason: optionalText({ label: 'the reason', max: 500 }),
});

export const setReservationStatusInTx = atomic(async function setReservationStatusInTx(
  tx: Tx,
  reservationId: string,
  input: SetReservationStatusInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(statusSchema, input);
  const reservation = await lockReservation(tx, reservationId);
  const from = reservation.status;
  const to = data.status;

  if (from === to) return requireDetail(tx, reservation.id);

  if (!canTransitionReservation(from, to)) {
    throw new InvalidTransitionError({
      entity: 'reservation',
      from,
      to,
      allowed: RESERVATION_TRANSITIONS[from],
      message:
        from === 'cancelled'
          ? `Reservation ${reservation.reference} is cancelled. To bring it back, reopen it: that works only if its villas are still free for those nights.`
          : undefined,
    });
  }

  if (to === 'cancelled' && data.reason === null) {
    throw ValidationError.forField(
      'reason',
      'Say in a few words why the reservation is being cancelled. It is kept with the record.',
    );
  }

  if (to === 'checked_in' || to === 'no_show') {
    const property = await getProperty(tx);
    const today = todayInTimeZone(property.timezone);
    if (compareDates(today, reservation.checkIn) < 0) {
      const day = formatDate(reservation.checkIn);
      throw new ConflictError(
        'stay_not_started',
        to === 'checked_in'
          ? `This stay starts on ${day}. It can be checked in from that day. If the guest has arrived early, change the dates first.`
          : `This stay starts on ${day}. It can be marked as a no-show from that day. To release the nights before then, cancel it.`,
        { reference: reservation.reference, checkIn: reservation.checkIn, today },
      );
    }
  }

  const releases = !reservationHoldsNights(to);
  await tx`
    update app.reservations
    set
      status = ${to},
      cancelled_at = ${to === 'cancelled' ? tx`now()` : null},
      cancellation_reason = ${to === 'cancelled' ? data.reason : reservation.cancellationReason}
    where id = ${reservation.id}
  `;
  if (releases) {
    // Releasing never conflicts with anything, and the rows stay as history.
    await tx`
      update app.stay_allocations
      set is_active = false
      where reservation_id = ${reservation.id} and is_active
    `;
  }

  const label = to.replace('_', ' ');
  await recordAudit(tx, {
    actor,
    action: to === 'cancelled' ? 'reservation.cancel' : 'reservation.status',
    entityType: 'reservation',
    entityId: reservation.id,
    summary:
      to === 'cancelled'
        ? `Cancelled reservation ${reservation.reference}: ${(data.reason ?? '').replace(/[.\s]+$/, '')}. Its nights are released.`
        : `Changed reservation ${reservation.reference} from ${from.replace('_', ' ')} to ${label}${releases ? '. Its nights are released' : ''}.`,
    before: { status: from },
    after: {
      status: to,
      ...(to === 'cancelled' ? { cancellationReason: data.reason } : {}),
      ...(data.reason !== null && to !== 'cancelled' ? { reason: data.reason } : {}),
      holdsNights: !releases,
    },
    ipHash: hash,
  });
  return requireDetail(tx, reservation.id);
});

/**
 * Moves a reservation to another status. Exactly these moves exist:
 *
 *   tentative → confirmed → checked_in → checked_out
 *   tentative | confirmed → cancelled   (a reason is required)
 *   confirmed → no_show
 *
 * Cancelling and marking a no-show release the nights: the allocations are
 * switched off and kept as history. A stay can be checked in or marked as a
 * no-show from its check-in day on, not before. Asking for the status the
 * reservation already has changes nothing and is not an error.
 *
 * @throws NotFoundError, ValidationError, InvalidTransitionError, ConflictError (`stay_not_started`)
 */
export async function setReservationStatus(
  reservationId: string,
  input: SetReservationStatusInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) => setReservationStatusInTx(tx, reservationId, input, actor, ipHash));
}

export interface CancelReservationInput {
  /** Why, in a few words. Kept with the record. */
  reason: string;
}

export const cancelReservationInTx = atomic(async function cancelReservationInTx(
  tx: Tx,
  reservationId: string,
  input: CancelReservationInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return setReservationStatusInTx(
    tx,
    reservationId,
    { status: 'cancelled', reason: input?.reason },
    actor,
    ipHash,
  );
});

/**
 * Cancels a tentative or confirmed reservation and releases its nights.
 * @throws NotFoundError, ValidationError (no reason), InvalidTransitionError
 */
export async function cancelReservation(
  reservationId: string,
  input: CancelReservationInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) => cancelReservationInTx(tx, reservationId, input, actor, ipHash));
}

// ---------------------------------------------------------------------------
// Reopen
// ---------------------------------------------------------------------------

export interface ReopenReservationInput {
  /** The status to come back in. Defaults to `tentative`. */
  status?: ReopenReservationStatus;
}

const reopenSchema = z.object({
  status: z
    .enum(REOPEN_RESERVATION_STATUSES, { error: 'Choose tentative or confirmed.' })
    .optional(),
});

export const reopenCancelledReservationInTx = atomic(async function reopenCancelledReservationInTx(
  tx: Tx,
  reservationId: string,
  input: ReopenReservationInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(reopenSchema, input ?? {});
  const to = data.status ?? 'tentative';
  const reservation = await lockReservation(tx, reservationId);

  if (reservation.status !== 'cancelled') {
    throw new InvalidTransitionError({
      entity: 'reservation',
      from: reservation.status,
      to,
      allowed: RESERVATION_TRANSITIONS[reservation.status],
      message: `Only a cancelled reservation can be reopened. Reservation ${reservation.reference} is ${reservation.status.replace('_', ' ')}.`,
    });
  }

  const allocations = await allocationsOf(tx, reservation.id);
  if (allocations.length === 0) {
    throw new ConflictError(
      'reservation_has_no_units',
      `Reservation ${reservation.reference} has no villas to hold. Enter the stay again as a new reservation.`,
      { reference: reservation.reference },
    );
  }
  const units = allocations.map((allocation) => allocation.unit);
  const range: DateRange = { startsOn: reservation.checkIn, endsOn: reservation.checkOut };

  // Switching an allocation back on is checked by the database like a new one:
  // if anything took one of the nights in the meantime, the statement fails and
  // the savepoint leaves the reservation cancelled, exactly as it was.
  await holdUnits(tx, { units, range, excludeReservationId: reservation.id }, async (sp) => {
    await sp`
      update app.reservations
      set status = ${to}, cancelled_at = null, cancellation_reason = null
      where id = ${reservation.id}
    `;
    await sp`
      update app.stay_allocations
      set is_active = true
      where reservation_id = ${reservation.id}
    `;
  });

  await recordAudit(tx, {
    actor,
    action: 'reservation.reopen',
    entityType: 'reservation',
    entityId: reservation.id,
    summary: `Reopened cancelled reservation ${reservation.reference} as ${to}. It holds ${unitNames(units)} again for ${formatDateRange(reservation.checkIn, reservation.checkOut)}.`,
    before: { status: 'cancelled', cancellationReason: reservation.cancellationReason },
    after: { status: to, holdsNights: true },
    ipHash: hash,
  });
  return requireDetail(tx, reservation.id);
});

/**
 * Brings a cancelled reservation back, as tentative (the default) or
 * confirmed. It has to win its nights again: if any of its units has been
 * given to someone else or blocked for any of those nights, or has gone out of
 * service, nothing changes and UnitUnavailableError says what is in the way.
 *
 * Who may do this (the contract says the owner) is for the caller to check.
 *
 * @throws NotFoundError, InvalidTransitionError (not cancelled), ConflictError, UnitUnavailableError
 */
export async function reopenCancelledReservation(
  reservationId: string,
  input: ReopenReservationInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) =>
    reopenCancelledReservationInTx(tx, reservationId, input, actor, ipHash),
  );
}

// ---------------------------------------------------------------------------
// Payment record and other details
// ---------------------------------------------------------------------------

export interface RecordReservationPaymentInput {
  paymentStatus?: PaymentStatus;
  /** In paise; null clears it. */
  quotedTotalMinor?: number | null;
}

const paymentSchema = z.object({
  paymentStatus: paymentStatusField.optional(),
  quotedTotalMinor: quotedTotalField.nullable().optional(),
});

export const recordReservationPaymentInTx = atomic(async function recordReservationPaymentInTx(
  tx: Tx,
  reservationId: string,
  input: RecordReservationPaymentInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(paymentSchema, input);
  const reservation = await lockReservation(tx, reservationId);

  const changes: Record<string, string | number | null> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  if (data.paymentStatus !== undefined && data.paymentStatus !== reservation.paymentStatus) {
    changes.payment_status = data.paymentStatus;
    before.paymentStatus = reservation.paymentStatus;
    after.paymentStatus = data.paymentStatus;
  }
  if (
    data.quotedTotalMinor !== undefined &&
    data.quotedTotalMinor !== reservation.quotedTotalMinor
  ) {
    changes.quoted_total_minor = data.quotedTotalMinor;
    before.quotedTotalMinor = reservation.quotedTotalMinor;
    after.quotedTotalMinor = data.quotedTotalMinor;
  }
  if (Object.keys(changes).length === 0) return requireDetail(tx, reservation.id);

  await tx`update app.reservations set ${tx(changes)} where id = ${reservation.id}`;
  await recordAudit(tx, {
    actor,
    action: 'reservation.payment',
    entityType: 'reservation',
    entityId: reservation.id,
    summary: `Updated the payment record of reservation ${reservation.reference}: ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });
  return requireDetail(tx, reservation.id);
});

/**
 * Records what the owner quoted and whether the guest has paid. It is a note
 * for the owner: nothing in this system collects money. Allowed in any status
 * (a refund is recorded after a cancellation).
 *
 * @throws NotFoundError, ValidationError
 */
export async function recordReservationPayment(
  reservationId: string,
  input: RecordReservationPaymentInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) =>
    recordReservationPaymentInTx(tx, reservationId, input, actor, ipHash),
  );
}

/** What `updateReservationDetails` accepts. Fields left out stay as they are. */
export interface UpdateReservationDetailsInput {
  adults?: number;
  children?: number;
  /** Null or blank clears them. */
  notes?: string | null;
  /** Null or blank clears it. */
  externalReference?: string | null;
  /** Replaces the source channel's record of the booking; null clears it. For imports. */
  externalPayload?: unknown;
  channelCode?: string;
}

const detailsSchema = z.object({
  adults: adultsField.optional(),
  children: childrenField.optional(),
  notes: patchText({ label: 'the notes', max: 4000 }),
  externalReference: patchText({ label: 'the external reference', max: 120 }),
  externalPayload: z.unknown().optional(),
  channelCode: channelCodeField.optional(),
});

export const updateReservationDetailsInTx = atomic(async function updateReservationDetailsInTx(
  tx: Tx,
  reservationId: string,
  input: UpdateReservationDetailsInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  const hash = cleanIpHash(ipHash);
  const data = parseInput(detailsSchema, input);
  const reservation = await lockReservation(tx, reservationId);

  const changes: Record<string, string | number | null> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const consider = (
    key: 'adults' | 'children' | 'notes' | 'externalReference',
    column: string,
    value: string | number | null | undefined,
  ) => {
    if (value === undefined || value === reservation[key]) return;
    changes[column] = value;
    before[key] = reservation[key];
    after[key] = value;
  };
  consider('adults', 'adults', data.adults);
  consider('children', 'children', data.children);
  consider('notes', 'notes', data.notes);
  consider('externalReference', 'external_reference', data.externalReference);

  let channelName: string | null = null;
  if (data.channelCode !== undefined) {
    const channel = await findChannel(tx, data.channelCode);
    if (!channel || !channel.isActive) {
      throw ValidationError.forField('channelCode', 'Choose where the booking came from.');
    }
    channelName = channel.name;
    if (channel.id !== reservation.sourceChannelId) {
      changes.source_channel_id = channel.id;
      before.channelId = reservation.sourceChannelId;
      after.channel = channel.code;
    }
  }
  // The payload is replaced whenever one is given: comparing two JSON documents
  // for sameness is not worth the doubt, and an import always has a fresh one.
  const replacesPayload = data.externalPayload !== undefined;
  const externalPayload = toExternalPayload(data.externalPayload);
  if (replacesPayload) after.externalPayload = externalPayload === null ? 'cleared' : 'replaced';

  if (Object.keys(changes).length === 0 && !replacesPayload) {
    return requireDetail(tx, reservation.id);
  }

  try {
    await withSavepoint(tx, async (sp) => {
      if (Object.keys(changes).length > 0) {
        await sp`update app.reservations set ${sp(changes)} where id = ${reservation.id}`;
      }
      if (replacesPayload) {
        await sp`
          update app.reservations
          set external_payload = ${externalPayload === null ? null : sp.json(externalPayload)}
          where id = ${reservation.id}
        `;
      }
    });
  } catch (error) {
    if (isPgError(error, PG.uniqueViolation, EXTERNAL_REFERENCE_CONSTRAINT)) {
      throw ValidationError.forField(
        'externalReference',
        `Another reservation ${channelName ? `from ${channelName} ` : ''}already has this external reference. Check the reference.`,
      );
    }
    throw error;
  }
  await recordAudit(tx, {
    actor,
    action: 'reservation.update',
    entityType: 'reservation',
    entityId: reservation.id,
    summary: `Changed reservation ${reservation.reference}: ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });
  return requireDetail(tx, reservation.id);
});

/**
 * Changes the number of guests, the notes, the source channel, the external
 * reference or the external payload of a reservation. Dates, units, status and
 * the payment record each have their own function.
 *
 * @throws NotFoundError, ValidationError
 */
export async function updateReservationDetails(
  reservationId: string,
  input: UpdateReservationDetailsInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<ReservationDetail> {
  return withTransaction((tx) =>
    updateReservationDetailsInTx(tx, reservationId, input, actor, ipHash),
  );
}
