import 'server-only';
import { z } from 'zod';
import { db } from '@/lib/db';
import {
  eachDate,
  earliest,
  latest,
  nightsBetween,
  toDayNumber,
  type CalendarDate,
} from '@/lib/dates';
import { ValidationError } from './errors';
import { selectHolders, selectUnits } from './queries';
import type { Db } from './sql';
import type {
  AllocationHolder,
  CalendarAllocation,
  CalendarCell,
  CalendarGrid,
  CalendarRow,
  DateRange,
  NightAvailability,
  Unit,
  UnitAvailability,
  UnitStatus,
} from './types';
import { calendarDate, parseInput, recordId } from './validation';

// Which unit is taken on which nights. Everything here reads active rows of
// app.stay_allocations, the one source of truth, and nothing else: a
// reservation row by itself holds nothing, and an enquiry never does.
//
// These are reads for the dashboard and for choosing units. They do not make a
// booking safe: only the database's exclusion constraint does that, at the
// moment of writing. A unit that is free here can be taken a moment later.

/** Longest range the per-night functions and the calendar accept, in days. */
export const MAX_AVAILABILITY_DAYS = 400;

const rangeSchema = z.object({
  startsOn: calendarDate('a start date'),
  endsOn: calendarDate('an end date'),
});

function parseRange(range: DateRange, maxDays?: number): DateRange {
  const parsed = parseInput(rangeSchema, range);
  const days = nightsBetween(parsed.startsOn, parsed.endsOn);
  if (days <= 0) {
    throw ValidationError.forField('endsOn', 'The end date must be after the start date.');
  }
  if (maxDays !== undefined && days > maxDays) {
    throw ValidationError.forField('endsOn', `Choose a range of ${maxDays} days or fewer.`);
  }
  return parsed;
}

const optionalRoomType = recordId('a room type').optional();
const optionalUnitIds = z.array(recordId('a unit')).optional();
const optionalDay = calendarDate('a date').optional();

// ---------------------------------------------------------------------------
// Holders and conflicts
// ---------------------------------------------------------------------------

export interface FindHoldersFilter {
  /** Only these units; all units when left out. */
  unitIds?: readonly string[];
  /** Holds that take at least one night of this range. */
  range?: DateRange;
  /** Holds that still take a night on or after this day. */
  from?: CalendarDate;
  /** Leave out this reservation's own allocations. */
  excludeReservationId?: string;
}

/**
 * Every active hold that matches, earliest first: for each, the unit, the
 * nights, and what is behind it (reservation reference, status and guest name;
 * block reason; or external reference).
 */
export async function findHolders(
  filter: FindHoldersFilter,
  sql: Db = db(),
): Promise<AllocationHolder[]> {
  const unitIds = parseInput(optionalUnitIds, filter.unitIds);
  if (unitIds && unitIds.length === 0) return [];
  return selectHolders(sql, {
    unitIds,
    overlapping: filter.range ? parseRange(filter.range) : undefined,
    from: parseInput(optionalDay, filter.from),
    excludeReservationId: parseInput(
      recordId('a reservation').optional(),
      filter.excludeReservationId,
    ),
  });
}

/**
 * The first thing in the way of giving these units for this range, or null
 * when nothing is. Meant for a friendly message ("Villa 3 is held by SR-4M8T2X
 * until 5 March") before or after a refused booking.
 */
export async function findFirstConflict(
  unitIds: readonly string[],
  range: DateRange,
  options: { excludeReservationId?: string } = {},
  sql: Db = db(),
): Promise<AllocationHolder | null> {
  const holders = await findHolders(
    { unitIds, range, excludeReservationId: options.excludeReservationId },
    sql,
  );
  return holders[0] ?? null;
}

// ---------------------------------------------------------------------------
// Free units
// ---------------------------------------------------------------------------

/**
 * Units that are in service and that nothing holds on any night of the range,
 * in display order. Pass a room type to look within it only.
 */
export async function findFreeUnits(
  range: DateRange,
  roomTypeId?: string,
  sql: Db = db(),
): Promise<Unit[]> {
  const parsed = parseRange(range);
  const type = parseInput(optionalRoomType, roomTypeId);
  return selectUnits(sql, { status: 'active', roomTypeId: type, freeBetween: parsed });
}

/**
 * For each night of the range: how many units are in service, how many are
 * held, and how many are free. One query, whatever the length of the range.
 */
export async function countFreeUnitsPerNight(
  range: DateRange,
  options: { roomTypeId?: string } = {},
  sql: Db = db(),
): Promise<NightAvailability[]> {
  const parsed = parseRange(range, MAX_AVAILABILITY_DAYS);
  const type = parseInput(optionalRoomType, options.roomTypeId);
  // The days are built from whole-number offsets: generate_series over dates
  // would go through timestamps and the session's time zone.
  return sql<NightAvailability[]>`
    with scope as (
      select u.id, u.status
      from app.units u
      where true ${type ? sql`and u.room_type_id = ${type}` : sql``}
    ),
    nights as (
      select ${parsed.startsOn}::date + step as night
      from generate_series(0, (${parsed.endsOn}::date - ${parsed.startsOn}::date) - 1) as step
    )
    select
      n.night::text as date,
      (select count(*)::int from scope where status = 'active') as "sellableUnits",
      count(distinct s.id)::int as "takenUnits",
      (
        (select count(*) from scope where status = 'active')
        - count(distinct s.id) filter (where s.status = 'active')
      )::int as "freeUnits"
    from nights n
    left join app.stay_allocations a
      on a.is_active and a.starts_on <= n.night and a.ends_on > n.night
    left join scope s on s.id = a.unit_id
    group by n.night
    order by n.night
  `;
}

// ---------------------------------------------------------------------------
// Units with what holds them (availability list and calendar share one query)
// ---------------------------------------------------------------------------

interface UnitWithHolders {
  unit: {
    id: string;
    code: string;
    name: string;
    status: UnitStatus;
    roomTypeId: string;
    roomTypeName: string;
  };
  holders: AllocationHolder[];
}

async function selectUnitsWithHolders(
  sql: Db,
  range: DateRange,
  filter: { roomTypeId?: string; unitIds?: readonly string[] },
): Promise<UnitWithHolders[]> {
  return sql<UnitWithHolders[]>`
    select
      jsonb_build_object(
        'id', u.id, 'code', u.code, 'name', u.name, 'status', u.status,
        'roomTypeId', u.room_type_id, 'roomTypeName', rt.name
      ) as unit,
      coalesce(held.holders, '[]'::jsonb) as holders
    from app.units u
    join app.room_types rt on rt.id = u.room_type_id
    left join lateral (
      select jsonb_agg(
        jsonb_build_object(
          'allocationId', a.id,
          'kind', a.kind,
          'unit', jsonb_build_object('id', u.id, 'code', u.code, 'name', u.name),
          'startsOn', a.starts_on,
          'endsOn', a.ends_on,
          'reservation', case when r.id is null then null else jsonb_build_object(
            'id', r.id, 'reference', r.reference, 'status', r.status, 'guestName', g.full_name
          ) end,
          'reason', a.reason,
          'externalReference', a.external_reference
        )
        order by a.starts_on, a.id
      ) as holders
      from app.stay_allocations a
      left join app.reservations r on r.id = a.reservation_id
      left join app.guests g on g.id = r.guest_id
      where a.unit_id = u.id
        and a.is_active
        and a.starts_on < ${range.endsOn}::date
        and a.ends_on > ${range.startsOn}::date
    ) held on true
    where true
      ${filter.roomTypeId ? sql`and u.room_type_id = ${filter.roomTypeId}` : sql``}
      ${filter.unitIds ? sql`and u.id = any(${[...filter.unitIds]})` : sql``}
    order by u.sort_order, u.name, u.code
  `;
}

/**
 * Every unit with whether it is free for the whole range and, if not, what
 * holds it and when. Out-of-service units are listed and are never free.
 */
export async function getUnitAvailability(
  range: DateRange,
  options: { roomTypeId?: string; unitIds?: readonly string[] } = {},
  sql: Db = db(),
): Promise<UnitAvailability[]> {
  const parsed = parseRange(range);
  const type = parseInput(optionalRoomType, options.roomTypeId);
  const unitIds = parseInput(optionalUnitIds, options.unitIds);
  if (unitIds && unitIds.length === 0) return [];
  const rows = await selectUnitsWithHolders(sql, parsed, { roomTypeId: type, unitIds });
  return rows.map(({ unit, holders }) => ({
    unit: {
      id: unit.id,
      code: unit.code,
      name: unit.name,
      status: unit.status,
      roomTypeId: unit.roomTypeId,
    },
    isFree: unit.status === 'active' && holders.length === 0,
    holders,
  }));
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

function buildRow(row: UnitWithHolders, range: DateRange, days: CalendarDate[]): CalendarRow {
  const gridStart = toDayNumber(range.startsOn);
  const cells: CalendarCell[] = days.map((date) => ({
    date,
    state: 'free',
    allocationIndex: null,
    isStart: false,
    isEnd: false,
  }));
  const allocations: CalendarAllocation[] = row.holders.map((holder, index) => {
    const visibleFrom = latest(holder.startsOn, range.startsOn);
    const visibleTo = earliest(holder.endsOn, range.endsOn);
    const first = toDayNumber(visibleFrom) - gridStart;
    const last = toDayNumber(visibleTo) - gridStart - 1;
    for (let position = first; position <= last; position += 1) {
      const cell = cells[position];
      if (!cell) continue;
      cell.state = holder.kind;
      cell.allocationIndex = index;
      cell.isStart = cell.date === holder.startsOn;
      // The last night held is the day before the exclusive end.
      cell.isEnd = toDayNumber(cell.date) + 1 === toDayNumber(holder.endsOn);
    }
    return { ...holder, visibleFrom, visibleTo };
  });
  return { unit: row.unit, cells, allocations };
}

/**
 * The dashboard grid: one row per unit, one cell per day, read in a single
 * query. A cell is the night that starts on its day; it says whether the unit
 * is free that night or what holds it. Each row also lists its allocations
 * with the part of each that falls inside the grid, for drawing bars.
 *
 * `range` may cover at most 400 days.
 */
export async function getCalendar(
  range: DateRange,
  options: { roomTypeId?: string } = {},
  sql: Db = db(),
): Promise<CalendarGrid> {
  const parsed = parseRange(range, MAX_AVAILABILITY_DAYS);
  const type = parseInput(optionalRoomType, options.roomTypeId);
  const unitRows = await selectUnitsWithHolders(sql, parsed, { roomTypeId: type });
  const days = eachDate(parsed.startsOn, parsed.endsOn);
  const rows = unitRows.map((row) => buildRow(row, parsed, days));
  const freeUnitsByDay = days.map(
    (_, position) =>
      rows.filter((row) => row.unit.status === 'active' && row.cells[position]?.state === 'free')
        .length,
  );
  return { startsOn: parsed.startsOn, endsOn: parsed.endsOn, days, rows, freeUnitsByDay };
}
