import 'server-only';
import type { CalendarDate } from '@/lib/dates';
import { digitsOf } from './contact';
import { normaliseReference } from './references';
import { likePattern, type Db, type PageWindow } from './sql';
import type {
  AllocationHolder,
  AuditTrailEntry,
  EnquiryListItem,
  EnquiryStatus,
  ReservationListItem,
  ReservationStatus,
  Unit,
  UnitStatus,
} from './types';

// The SELECTs that more than one service needs, kept in one place so that a
// list, a detail page and the dashboard read a record in exactly the same
// shape. Not part of the public API.
//
// Every stay date is selected as text ('YYYY-MM-DD'), so the result does not
// depend on how the connection was configured to parse DATE columns.

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

export interface UnitFilter {
  id?: string;
  ids?: readonly string[];
  roomTypeId?: string;
  status?: UnitStatus;
  /** Only units nothing holds on any night of this half-open range. */
  freeBetween?: { startsOn: CalendarDate; endsOn: CalendarDate };
}

export async function selectUnits(sql: Db, filter: UnitFilter): Promise<Unit[]> {
  const free = filter.freeBetween;
  return sql<Unit[]>`
    select
      u.id,
      u.property_id as "propertyId",
      u.room_type_id as "roomTypeId",
      rt.code as "roomTypeCode",
      rt.name as "roomTypeName",
      u.code,
      u.name,
      u.status,
      u.sort_order as "sortOrder",
      u.notes,
      u.created_at as "createdAt",
      u.updated_at as "updatedAt"
    from app.units u
    join app.room_types rt on rt.id = u.room_type_id
    where true
      ${filter.id ? sql`and u.id = ${filter.id}` : sql``}
      ${filter.ids ? sql`and u.id = any(${[...filter.ids]})` : sql``}
      ${filter.roomTypeId ? sql`and u.room_type_id = ${filter.roomTypeId}` : sql``}
      ${filter.status ? sql`and u.status = ${filter.status}` : sql``}
      ${
        free
          ? sql`and not exists (
              select 1
              from app.stay_allocations a
              where a.unit_id = u.id
                and a.is_active
                and a.starts_on < ${free.endsOn}::date
                and a.ends_on > ${free.startsOn}::date
            )`
          : sql``
      }
    order by u.sort_order, u.name, u.code
  `;
}

// ---------------------------------------------------------------------------
// What holds a unit
// ---------------------------------------------------------------------------

export interface HolderFilter {
  unitIds?: readonly string[];
  /** Holds that take at least one night of this half-open range. */
  overlapping?: { startsOn: CalendarDate; endsOn: CalendarDate };
  /** Holds that still take a night on or after this day. */
  from?: CalendarDate;
  /** Leave out the allocations of this reservation (it does not conflict with itself). */
  excludeReservationId?: string;
}

/** Active allocations with what stands behind each, earliest first. */
export async function selectHolders(sql: Db, filter: HolderFilter): Promise<AllocationHolder[]> {
  const range = filter.overlapping;
  return sql<AllocationHolder[]>`
    select
      a.id as "allocationId",
      a.kind,
      jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name) as unit,
      a.starts_on::text as "startsOn",
      a.ends_on::text as "endsOn",
      case when r.id is null then null else jsonb_build_object(
        'id', r.id, 'reference', r.reference, 'status', r.status, 'guestName', g.full_name
      ) end as reservation,
      a.reason,
      a.external_reference as "externalReference"
    from app.stay_allocations a
    join app.units u on u.id = a.unit_id
    left join app.reservations r on r.id = a.reservation_id
    left join app.guests g on g.id = r.guest_id
    where a.is_active
      ${filter.unitIds ? sql`and a.unit_id = any(${[...filter.unitIds]})` : sql``}
      ${
        range
          ? sql`and a.starts_on < ${range.endsOn}::date and a.ends_on > ${range.startsOn}::date`
          : sql``
      }
      ${filter.from ? sql`and a.ends_on > ${filter.from}::date` : sql``}
      ${
        filter.excludeReservationId
          ? sql`and a.reservation_id is distinct from ${filter.excludeReservationId}`
          : sql``
      }
    order by a.starts_on, u.sort_order, u.code, a.id
  `;
}

// ---------------------------------------------------------------------------
// Reservations
// ---------------------------------------------------------------------------

export type ReservationOrder = 'check_in_asc' | 'check_in_desc' | 'created_desc';

export interface ReservationQuery {
  id?: string;
  reference?: string;
  /** Exact match on the source channel's identifier; combine with `channelCode`. */
  externalReference?: string;
  statuses?: readonly ReservationStatus[];
  /** Stays that hold at least one night on or after this day. */
  staysFrom?: CalendarDate;
  /** Stays that hold at least one night before this day (exclusive). */
  staysTo?: CalendarDate;
  checkInOn?: CalendarDate;
  checkOutOn?: CalendarDate;
  /** Check-in strictly after this day. */
  checkInAfter?: CalendarDate;
  channelCode?: string;
  guestId?: string;
  unitId?: string;
  enquiryId?: string;
  /** Matches the reference, the external reference and the guest's name, email or phone. */
  search?: string;
  order?: ReservationOrder;
  window?: PageWindow;
  /** Row cap when no page window is given. */
  limit?: number;
}

export type ReservationRow = ReservationListItem & { totalCount: number };

function reservationConditions(sql: Db, query: ReservationQuery) {
  const search = query.search?.trim();
  const pattern = search ? likePattern(search) : null;
  const digits = search ? digitsOf(search) : '';
  // "sr 4m8t2x" and "SR4M8T2X" are the reference SR-4M8T2X.
  const typedReference = search ? normaliseReference(search) : null;
  return sql`
    ${query.id ? sql`and r.id = ${query.id}` : sql``}
    ${query.reference ? sql`and r.reference = ${query.reference}` : sql``}
    ${query.externalReference ? sql`and r.external_reference = ${query.externalReference}` : sql``}
    ${query.statuses ? sql`and r.status::text = any(${[...query.statuses]})` : sql``}
    ${query.staysFrom ? sql`and r.check_out > ${query.staysFrom}::date` : sql``}
    ${query.staysTo ? sql`and r.check_in < ${query.staysTo}::date` : sql``}
    ${query.checkInOn ? sql`and r.check_in = ${query.checkInOn}::date` : sql``}
    ${query.checkOutOn ? sql`and r.check_out = ${query.checkOutOn}::date` : sql``}
    ${query.checkInAfter ? sql`and r.check_in > ${query.checkInAfter}::date` : sql``}
    ${query.channelCode ? sql`and c.code = ${query.channelCode}` : sql``}
    ${query.guestId ? sql`and r.guest_id = ${query.guestId}` : sql``}
    ${query.enquiryId ? sql`and r.enquiry_id = ${query.enquiryId}` : sql``}
    ${
      query.unitId
        ? sql`and exists (
            select 1 from app.stay_allocations sa
            where sa.reservation_id = r.id and sa.unit_id = ${query.unitId}
          )`
        : sql``
    }
    ${
      pattern
        ? sql`and (
            r.reference ilike ${pattern}
            ${typedReference ? sql`or r.reference = ${typedReference}` : sql``}
            or r.external_reference ilike ${pattern}
            or g.full_name ilike ${pattern}
            or g.email ilike ${pattern}
            or g.phone ilike ${pattern}
            ${digits.length >= 4 ? sql`or g.phone_normalised like ${`%${digits}%`}` : sql``}
          )`
        : sql``
    }
  `;
}

/**
 * Reservations with their guest, channel and units, in one query. Each row
 * carries the count of all rows that match, for paging.
 */
export async function selectReservations(
  sql: Db,
  query: ReservationQuery,
): Promise<ReservationRow[]> {
  const order =
    query.order === 'check_in_desc'
      ? sql`r.check_in desc, r.created_at desc, r.id`
      : query.order === 'created_desc'
        ? sql`r.created_at desc, r.id`
        : sql`r.check_in asc, r.created_at asc, r.id`;
  const limit = query.window?.pageSize ?? query.limit ?? null;
  const offset = query.window?.offset ?? 0;
  return sql<ReservationRow[]>`
    select
      r.id,
      r.reference,
      r.property_id as "propertyId",
      r.guest_id as "guestId",
      r.enquiry_id as "enquiryId",
      r.status,
      r.check_in::text as "checkIn",
      r.check_out::text as "checkOut",
      (r.check_out - r.check_in) as nights,
      r.adults,
      r.children,
      r.external_reference as "externalReference",
      r.quoted_total_minor as "quotedTotalMinor",
      r.currency,
      r.payment_status as "paymentStatus",
      r.notes,
      r.cancelled_at as "cancelledAt",
      r.cancellation_reason as "cancellationReason",
      r.created_by as "createdBy",
      r.created_at as "createdAt",
      r.updated_at as "updatedAt",
      jsonb_build_object(
        'id', g.id, 'fullName', g.full_name, 'email', g.email, 'phone', g.phone
      ) as guest,
      jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'kind', c.kind) as channel,
      coalesce(held.units, '[]'::jsonb) as units,
      (count(*) over ())::int as "totalCount"
    from app.reservations r
    join app.guests g on g.id = r.guest_id
    join app.channels c on c.id = r.source_channel_id
    left join lateral (
      select jsonb_agg(
        jsonb_build_object('id', x.id, 'code', x.code, 'name', x.name)
        order by x.sort_order, x.name, x.code
      ) as units
      from (
        select distinct u.id, u.code, u.name, u.sort_order
        from app.stay_allocations sa
        join app.units u on u.id = sa.unit_id
        where sa.reservation_id = r.id
      ) x
    ) held on true
    where true
      ${reservationConditions(sql, query)}
    order by ${order}
    ${limit === null ? sql`` : sql`limit ${limit} offset ${offset}`}
  `;
}

export async function countReservations(sql: Db, query: ReservationQuery): Promise<number> {
  const rows = await sql<{ total: number }[]>`
    select count(*)::int as total
    from app.reservations r
    join app.guests g on g.id = r.guest_id
    join app.channels c on c.id = r.source_channel_id
    where true
      ${reservationConditions(sql, query)}
  `;
  return rows[0]?.total ?? 0;
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------

export interface EnquiryQuery {
  id?: string;
  reference?: string;
  statuses?: readonly EnquiryStatus[];
  guestId?: string;
  /** Check-in on or after this day. */
  checkInFrom?: CalendarDate;
  /** Check-in before this day (exclusive). */
  checkInTo?: CalendarDate;
  /** Received at or after this instant. */
  receivedFrom?: Date;
  /** Received before this instant. */
  receivedTo?: Date;
  /** Matches the reference, the message and the guest's name, email or phone. */
  search?: string;
  window?: PageWindow;
  limit?: number;
}

export type EnquiryRow = EnquiryListItem & { totalCount: number };

function enquiryConditions(sql: Db, query: EnquiryQuery) {
  const search = query.search?.trim();
  const pattern = search ? likePattern(search) : null;
  const digits = search ? digitsOf(search) : '';
  const typedReference = search ? normaliseReference(search) : null;
  return sql`
    ${query.id ? sql`and e.id = ${query.id}` : sql``}
    ${query.reference ? sql`and e.reference = ${query.reference}` : sql``}
    ${query.statuses ? sql`and e.status::text = any(${[...query.statuses]})` : sql``}
    ${query.guestId ? sql`and e.guest_id = ${query.guestId}` : sql``}
    ${query.checkInFrom ? sql`and e.check_in >= ${query.checkInFrom}::date` : sql``}
    ${query.checkInTo ? sql`and e.check_in < ${query.checkInTo}::date` : sql``}
    ${query.receivedFrom ? sql`and e.created_at >= ${query.receivedFrom}` : sql``}
    ${query.receivedTo ? sql`and e.created_at < ${query.receivedTo}` : sql``}
    ${
      pattern
        ? sql`and (
            e.reference ilike ${pattern}
            ${typedReference ? sql`or e.reference = ${typedReference}` : sql``}
            or e.message ilike ${pattern}
            or g.full_name ilike ${pattern}
            or g.email ilike ${pattern}
            or g.phone ilike ${pattern}
            ${digits.length >= 4 ? sql`or g.phone_normalised like ${`%${digits}%`}` : sql``}
          )`
        : sql``
    }
  `;
}

/**
 * Enquiries, newest first, with their guest, channel and the reservation made
 * from each (if any), in one query.
 */
export async function selectEnquiries(sql: Db, query: EnquiryQuery): Promise<EnquiryRow[]> {
  const limit = query.window?.pageSize ?? query.limit ?? null;
  const offset = query.window?.offset ?? 0;
  return sql<EnquiryRow[]>`
    select
      e.id,
      e.reference,
      e.property_id as "propertyId",
      e.guest_id as "guestId",
      e.room_type_id as "roomTypeId",
      e.preferred_room as "preferredRoom",
      e.check_in::text as "checkIn",
      e.check_out::text as "checkOut",
      (e.check_out - e.check_in) as nights,
      e.adults,
      e.children,
      e.units_requested as "unitsRequested",
      e.message,
      e.status,
      e.consent_at as "consentAt",
      e.user_agent as "userAgent",
      e.handled_by as "handledBy",
      e.handled_at as "handledAt",
      e.internal_notes as "internalNotes",
      e.created_at as "createdAt",
      e.updated_at as "updatedAt",
      jsonb_build_object(
        'id', g.id, 'fullName', g.full_name, 'email', g.email, 'phone', g.phone
      ) as guest,
      jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'kind', c.kind) as channel,
      made.reservation,
      (count(*) over ())::int as "totalCount"
    from app.enquiries e
    join app.guests g on g.id = e.guest_id
    join app.channels c on c.id = e.source_channel_id
    left join lateral (
      select jsonb_build_object(
        'id', r.id, 'reference', r.reference, 'status', r.status
      ) as reservation
      from app.reservations r
      where r.enquiry_id = e.id
      order by r.created_at desc, r.id
      limit 1
    ) made on true
    where true
      ${enquiryConditions(sql, query)}
    order by e.created_at desc, e.id
    ${limit === null ? sql`` : sql`limit ${limit} offset ${offset}`}
  `;
}

export async function countEnquiries(sql: Db, query: EnquiryQuery): Promise<number> {
  const rows = await sql<{ total: number }[]>`
    select count(*)::int as total
    from app.enquiries e
    join app.guests g on g.id = e.guest_id
    where true
      ${enquiryConditions(sql, query)}
  `;
  return rows[0]?.total ?? 0;
}

// ---------------------------------------------------------------------------
// Audit trail of one record
// ---------------------------------------------------------------------------

const AUDIT_TRAIL_LIMIT = 200;

/** The audit entries about one record, newest first. */
export async function selectAuditTrail(
  sql: Db,
  entityType: string,
  entityId: string,
): Promise<AuditTrailEntry[]> {
  return sql<AuditTrailEntry[]>`
    select
      l.id::text as id,
      l.at,
      l.actor_admin_id as "actorAdminId",
      l.actor_label as "actorLabel",
      l.action,
      l.summary,
      l.before,
      l.after
    from app.audit_log l
    where l.entity_type = ${entityType} and l.entity_id = ${entityId}
    order by l.id desc
    limit ${AUDIT_TRAIL_LIMIT}
  `;
}
