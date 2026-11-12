import 'server-only';
import type postgres from 'postgres';
import type { AuditTrailEntry, Page } from '@/lib/booking/types';
import { PROPERTY_TIME_ZONE, addDays, isValidDate, type CalendarDate } from '@/lib/dates';
import { db } from '@/lib/db';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './list-params';

// Reading the audit log (app.audit_log): the whole history, paged and filtered,
// for the History page, and the entries about one record for records the
// booking core does not return a trail for (guests, villas, rates, blocks).
//
// Read-only. The address hash stored with each entry is never selected: it is
// of no use on a screen.

type Db = postgres.Sql | postgres.TransactionSql;

/** One line of the history: an audit entry and the record it is about. */
export interface AuditLogEntry extends AuditTrailEntry {
  /** Kind of record: `reservation`, `enquiry`, `guest`, `unit`, `admin_user`, ... */
  entityType: string;
  /** Id of that record as text, or null when the action concerns no single record. */
  entityId: string | null;
}

export interface AuditLogFilter {
  /**
   * The start of the action name: `reservation.` for everything about bookings,
   * `auth.login` for sign-ins, `block.create` for one action. Lower-case words
   * joined by dots and underscores; anything else is ignored.
   */
  actionPrefix?: string;
  /** Kind of record, exactly as stored: `reservation`, `guest`, `unit`, ... */
  entityType?: string;
  /** With `entityType`: the history of one record. */
  entityId?: string;
  /** Only what this dashboard user did. */
  actorAdminId?: string;
  /** First day to include, a calendar day at the property. */
  from?: CalendarDate;
  /** Last day to include (the whole of that day), a calendar day at the property. */
  to?: CalendarDate;
  /** 1-based; defaults to 1. */
  page?: number;
  /** Defaults to 25, at most 100. */
  pageSize?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION_PREFIX = /^[a-z][a-z_]*(\.[a-z_]*)?$/;
const ENTITY_TYPE = /^[a-z][a-z_]{0,39}$/;
const MAX_ENTITY_ID_LENGTH = 100;

interface CleanFilter {
  actionPrefix: string | null;
  entityType: string | null;
  entityId: string | null;
  actorAdminId: string | null;
  from: CalendarDate | null;
  /** Exclusive: the day after the last day asked for. */
  until: CalendarDate | null;
  /** True when a filter value was given that can match nothing. */
  impossible: boolean;
}

function cleanFilter(filter: AuditLogFilter): CleanFilter {
  const prefix = filter.actionPrefix?.trim() ?? '';
  const entityType = filter.entityType?.trim() ?? '';
  const entityId = filter.entityId?.trim() ?? '';
  const actor = filter.actorAdminId?.trim() ?? '';
  const from = filter.from && isValidDate(filter.from) ? filter.from : null;
  const to = filter.to && isValidDate(filter.to) ? filter.to : null;
  return {
    actionPrefix: prefix && ACTION_PREFIX.test(prefix) ? prefix : null,
    entityType: entityType && ENTITY_TYPE.test(entityType) ? entityType : null,
    entityId: entityId && entityId.length <= MAX_ENTITY_ID_LENGTH ? entityId : null,
    actorAdminId: actor && UUID.test(actor) ? actor.toLowerCase() : null,
    from,
    until: to ? addDays(to, 1) : null,
    // An id that is not an id names nobody: the answer is an empty list, not everything.
    impossible: actor !== '' && !UUID.test(actor),
  };
}

function conditions(sql: Db, filter: CleanFilter, timeZone: string) {
  return sql`
    ${filter.impossible ? sql`and false` : sql``}
    ${filter.actionPrefix ? sql`and starts_with(l.action, ${filter.actionPrefix})` : sql``}
    ${filter.entityType ? sql`and l.entity_type = ${filter.entityType}` : sql``}
    ${filter.entityId ? sql`and l.entity_id = ${filter.entityId}` : sql``}
    ${filter.actorAdminId ? sql`and l.actor_admin_id = ${filter.actorAdminId}::uuid` : sql``}
    ${
      filter.from
        ? sql`and l.at >= (${filter.from}::date)::timestamp at time zone ${timeZone}`
        : sql``
    }
    ${
      filter.until
        ? sql`and l.at < (${filter.until}::date)::timestamp at time zone ${timeZone}`
        : sql``
    }
  `;
}

function pageWindow(filter: AuditLogFilter): { page: number; pageSize: number; offset: number } {
  const rawPage = filter.page;
  const rawSize = filter.pageSize;
  const page = rawPage !== undefined && Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    rawSize !== undefined && Number.isInteger(rawSize) && rawSize >= 1
      ? Math.min(rawSize, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/**
 * The history, newest first, one page at a time. Dates are days at the
 * property (Asia/Kolkata unless `timeZone` says otherwise), both inclusive.
 * A filter value that is not well formed is ignored, except a malformed
 * `actorAdminId`, which matches nothing.
 *
 * One query per page (a second one only for a page past the end).
 */
export async function listAuditLog(
  filter: AuditLogFilter = {},
  options: { timeZone?: string; sql?: Db } = {},
): Promise<Page<AuditLogEntry>> {
  const sql = options.sql ?? db();
  const timeZone = options.timeZone ?? PROPERTY_TIME_ZONE;
  const clean = cleanFilter(filter);
  const window = pageWindow(filter);

  const rows = await sql<(AuditLogEntry & { totalCount: number })[]>`
    select
      l.id::text as id,
      l.at,
      l.actor_admin_id as "actorAdminId",
      l.actor_label as "actorLabel",
      l.action,
      l.entity_type as "entityType",
      l.entity_id as "entityId",
      l.summary,
      l.before,
      l.after,
      (count(*) over ())::int as "totalCount"
    from app.audit_log l
    where true
      ${conditions(sql, clean, timeZone)}
    order by l.at desc, l.id desc
    limit ${window.pageSize} offset ${window.offset}
  `;

  let total = rows[0]?.totalCount ?? 0;
  if (rows.length === 0 && window.page > 1) {
    // A page past the end has no row to carry the count.
    const counted = await sql<{ total: number }[]>`
      select count(*)::int as total
      from app.audit_log l
      where true
        ${conditions(sql, clean, timeZone)}
    `;
    total = counted[0]?.total ?? 0;
  }

  return {
    items: rows.map(({ totalCount: _totalCount, ...entry }) => entry),
    total,
    page: window.page,
    pageSize: window.pageSize,
    pageCount: Math.max(1, Math.ceil(total / window.pageSize)),
  };
}

const TRAIL_LIMIT = 200;

/**
 * The audit entries about one record, newest first (at most 200): what the
 * AuditTrail component shows. Bookings and enquiries already carry theirs
 * (`auditTrail` on `getReservation` and `getEnquiry`); use this for a guest, a
 * villa, a rate, a set of blocked dates or a dashboard user.
 */
export async function listRecordHistory(
  entityType: string,
  entityId: string,
  options: { limit?: number; sql?: Db } = {},
): Promise<AuditTrailEntry[]> {
  if (!ENTITY_TYPE.test(entityType) || entityId === '' || entityId.length > MAX_ENTITY_ID_LENGTH) {
    return [];
  }
  const sql = options.sql ?? db();
  const limit = Math.min(Math.max(1, Math.trunc(options.limit ?? TRAIL_LIMIT)), TRAIL_LIMIT);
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
    limit ${limit}
  `;
}
