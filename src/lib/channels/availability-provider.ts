import 'server-only';
import type postgres from 'postgres';
import { db } from '@/lib/db';
import { daysBetween, isValidRange, type DateOnly, type DateRange } from './date-only';

// Where availability is read from. The enquiry form, the optional public hint,
// the dashboard calendar and any Phase 2 export all ask an AvailabilityProvider,
// never the tables. There is one implementation, LocalInventoryProvider, which
// reads app.stay_allocations: a unit is taken on a night if, and only if, an
// active allocation covers that night.
//
// A unit that is out of service is not sellable, so it is never counted as
// free, whether or not anything is booked on it.

export type AllocationKind = 'reservation' | 'block' | 'external_hold';

export interface AvailabilityQuery {
  /** First night and exclusive end. */
  range: DateRange;
  /** Limit to one room type. */
  roomTypeId?: string;
  /** Limit to one property. Not needed while there is a single property. */
  propertyId?: string;
}

export interface NightAvailability {
  date: DateOnly;
  /** Units in service. */
  sellableUnits: number;
  /** Units in service with nothing held on this night. */
  freeUnits: number;
}

export interface UnitHold {
  allocationId: string;
  kind: AllocationKind;
  /** Set for `kind = 'reservation'`. */
  reservationId: string | null;
  startsOn: DateOnly;
  /** Exclusive. */
  endsOn: DateOnly;
}

export interface UnitAvailability {
  unitId: string;
  code: string;
  name: string;
  roomTypeId: string;
  status: 'active' | 'out_of_service';
  /** True when the unit is in service and nothing is held on any night of the range. */
  free: boolean;
  /** Active allocations that touch the range, earliest first. */
  holds: UnitHold[];
}

export interface AvailabilityProvider {
  /** One entry per night of the range, in order: how many units are free that night. */
  nightlyAvailability(query: AvailabilityQuery): Promise<NightAvailability[]>;
  /** One entry per unit, in display order: free or taken across the whole range. */
  unitAvailability(query: AvailabilityQuery): Promise<UnitAvailability[]>;
}

/** The longest range one query may cover (the dashboard calendar and the booking window fit well inside). */
export const MAX_AVAILABILITY_NIGHTS = 800;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkQuery(query: AvailabilityQuery): void {
  if (!isValidRange(query.range)) {
    throw new Error(
      'Availability: the range needs two calendar dates (YYYY-MM-DD) with the end after the start.',
    );
  }
  if (daysBetween(query.range.startsOn, query.range.endsOn) > MAX_AVAILABILITY_NIGHTS) {
    throw new Error(`Availability: a range may cover at most ${MAX_AVAILABILITY_NIGHTS} nights.`);
  }
  for (const id of [query.roomTypeId, query.propertyId]) {
    if (id !== undefined && !UUID.test(id)) {
      throw new Error('Availability: roomTypeId and propertyId must be ids.');
    }
  }
}

/**
 * How many units are free on every night of the range: the number a guest can
 * be offered for the whole stay. (The lowest nightly count can be higher than
 * this, because different units may be free on different nights.)
 *
 * With `ignoreReservationId`, the nights that reservation already holds count
 * as free. Use it when asking whether a reservation could move to this range:
 * otherwise it would be in its own way.
 */
export function unitsFreeThroughout(
  units: UnitAvailability[],
  options: { ignoreReservationId?: string } = {},
): number {
  const own = options.ignoreReservationId;
  return units.filter(
    (unit) =>
      unit.status === 'active' &&
      unit.holds.every((hold) => own !== undefined && hold.reservationId === own),
  ).length;
}

type Queryable = postgres.Sql | postgres.TransactionSql;

interface NightRow {
  night: string;
  sellable_units: number;
  free_units: number;
}

interface UnitRow {
  id: string;
  code: string;
  name: string;
  room_type_id: string;
  status: 'active' | 'out_of_service';
  holds: {
    allocation_id: string;
    kind: AllocationKind;
    reservation_id: string | null;
    starts_on: string;
    ends_on: string;
  }[];
}

/**
 * Availability from this database's own inventory. Pass a transaction to read
 * inside it; with no argument it uses the connection pool.
 */
export class LocalInventoryProvider implements AvailabilityProvider {
  private readonly sql: Queryable | undefined;

  constructor(sql?: Queryable) {
    this.sql = sql;
  }

  private connection(): Queryable {
    return this.sql ?? db();
  }

  async nightlyAvailability(query: AvailabilityQuery): Promise<NightAvailability[]> {
    checkQuery(query);
    const sql = this.connection();
    const roomTypeId = query.roomTypeId ?? null;
    const propertyId = query.propertyId ?? null;
    // Dates are returned as text, so the result does not depend on how the
    // connection was configured to parse DATE columns.
    const rows = await sql<NightRow[]>`
      with nights as (
        select generate_series(
                 ${query.range.startsOn}::date,
                 ${query.range.endsOn}::date - 1,
                 interval '1 day'
               )::date as night
      ),
      sellable as (
        select u.id
          from app.units u
         where u.status = 'active'
           and (${roomTypeId}::uuid is null or u.room_type_id = ${roomTypeId}::uuid)
           and (${propertyId}::uuid is null or u.property_id = ${propertyId}::uuid)
      )
      select to_char(n.night, 'YYYY-MM-DD') as night,
             (select count(*)::int from sellable) as sellable_units,
             (select count(*)::int
                from sellable s
               where not exists (
                       select 1
                         from app.stay_allocations a
                        where a.unit_id = s.id
                          and a.is_active
                          and a.starts_on <= n.night
                          and a.ends_on > n.night
                     )) as free_units
        from nights n
       order by n.night
    `;
    return rows.map((row) => ({
      date: row.night,
      sellableUnits: row.sellable_units,
      freeUnits: row.free_units,
    }));
  }

  async unitAvailability(query: AvailabilityQuery): Promise<UnitAvailability[]> {
    checkQuery(query);
    const sql = this.connection();
    const roomTypeId = query.roomTypeId ?? null;
    const propertyId = query.propertyId ?? null;
    const rows = await sql<UnitRow[]>`
      select u.id,
             u.code,
             u.name,
             u.room_type_id,
             u.status,
             coalesce(
               jsonb_agg(
                 jsonb_build_object(
                   'allocation_id', a.id,
                   'kind', a.kind,
                   'reservation_id', a.reservation_id,
                   'starts_on', to_char(a.starts_on, 'YYYY-MM-DD'),
                   'ends_on', to_char(a.ends_on, 'YYYY-MM-DD')
                 )
                 order by a.starts_on, a.id
               ) filter (where a.id is not null),
               '[]'::jsonb
             ) as holds
        from app.units u
        left join app.stay_allocations a
          on a.unit_id = u.id
         and a.is_active
         and a.starts_on < ${query.range.endsOn}::date
         and a.ends_on > ${query.range.startsOn}::date
       where (${roomTypeId}::uuid is null or u.room_type_id = ${roomTypeId}::uuid)
         and (${propertyId}::uuid is null or u.property_id = ${propertyId}::uuid)
       group by u.id
       order by u.sort_order, u.code
    `;
    return rows.map((row) => ({
      unitId: row.id,
      code: row.code,
      name: row.name,
      roomTypeId: row.room_type_id,
      status: row.status,
      free: row.status === 'active' && row.holds.length === 0,
      holds: row.holds.map((hold) => ({
        allocationId: hold.allocation_id,
        kind: hold.kind,
        reservationId: hold.reservation_id,
        startsOn: hold.starts_on,
        endsOn: hold.ends_on,
      })),
    }));
  }
}

let shared: LocalInventoryProvider | undefined;

/** The provider the site uses. Phase 2 does not replace it: channels read from it too. */
export function availabilityProvider(): AvailabilityProvider {
  shared ??= new LocalInventoryProvider();
  return shared;
}
