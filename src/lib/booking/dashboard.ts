import 'server-only';
import { z } from 'zod';
import { db } from '@/lib/db';
import { addDays, todayInTimeZone, type CalendarDate } from '@/lib/dates';
import { countFreeUnitsPerNight } from './availability';
import { getProperty } from './property';
import { selectReservations } from './queries';
import type { Db } from './sql';
import { HOLDING_RESERVATION_STATUSES } from './status';
import type { DashboardSummary, ReservationListItem } from './types';
import { calendarDate, parseInput } from './validation';

// The numbers on the owner's home screen. Everything is read from real rows at
// the moment of asking; nothing is cached or estimated.

export const DASHBOARD_OCCUPANCY_NIGHTS = 14;
const DEFAULT_UPCOMING = 8;
const MAX_UPCOMING = 50;

export interface DashboardOptions {
  /** The day to report on. Defaults to today at the property. */
  today?: CalendarDate;
  /** How many upcoming reservations to list. Defaults to 8, at most 50. */
  upcomingLimit?: number;
}

const optionsSchema = z.object({
  today: calendarDate('a date').optional(),
  upcomingLimit: z.number().int().min(1).max(MAX_UPCOMING).optional(),
});

interface Counts {
  newEnquiries: number;
  inHouseReservations: number;
  inHouseUnits: number;
  inHouseGuests: number;
  tentativeReservations: number;
}

function items(rows: (ReservationListItem & { totalCount: number })[]): ReservationListItem[] {
  return rows.map(({ totalCount: _totalCount, ...item }) => item);
}

/**
 * What the owner's home screen shows: new enquiries, today's arrivals and
 * departures, who is in the house, how many villas are taken on each of the
 * next 14 nights, and the stays coming up.
 *
 * "In house" counts reservations marked as checked in. The occupancy figures
 * come from the allocations, so they also include tentative and confirmed
 * stays, blocks and external holds.
 *
 * Five queries, run side by side (and one more, for the property's time zone,
 * when `today` is not given).
 */
export async function getDashboardSummary(
  options: DashboardOptions = {},
  sql: Db = db(),
): Promise<DashboardSummary> {
  const parsed = parseInput(optionsSchema, options);
  const today = parsed.today ?? todayInTimeZone((await getProperty(sql)).timezone);
  const upcomingLimit = parsed.upcomingLimit ?? DEFAULT_UPCOMING;

  const [counts, arrivals, departures, upcoming, occupancy] = await Promise.all([
    sql<Counts[]>`
      select
        (select count(*)::int from app.enquiries e where e.status = 'new') as "newEnquiries",
        (select count(*)::int from app.reservations r where r.status = 'checked_in')
          as "inHouseReservations",
        (
          select count(distinct a.unit_id)::int
          from app.stay_allocations a
          join app.reservations r on r.id = a.reservation_id
          where r.status = 'checked_in' and a.is_active
        ) as "inHouseUnits",
        (
          select coalesce(sum(r.adults + r.children), 0)::int
          from app.reservations r
          where r.status = 'checked_in'
        ) as "inHouseGuests",
        (
          select count(*)::int
          from app.reservations r
          where r.status = 'tentative' and r.check_out > ${today}::date
        ) as "tentativeReservations"
    `,
    selectReservations(sql, { checkInOn: today, statuses: HOLDING_RESERVATION_STATUSES }),
    selectReservations(sql, { checkOutOn: today, statuses: HOLDING_RESERVATION_STATUSES }),
    selectReservations(sql, {
      checkInAfter: today,
      statuses: ['tentative', 'confirmed'],
      order: 'check_in_asc',
      limit: upcomingLimit,
    }),
    countFreeUnitsPerNight(
      { startsOn: today, endsOn: addDays(today, DASHBOARD_OCCUPANCY_NIGHTS) },
      {},
      sql,
    ),
  ]);

  const totals = counts[0];
  return {
    today,
    newEnquiries: totals?.newEnquiries ?? 0,
    arrivals: items(arrivals),
    departures: items(departures),
    inHouse: {
      reservations: totals?.inHouseReservations ?? 0,
      units: totals?.inHouseUnits ?? 0,
      guests: totals?.inHouseGuests ?? 0,
    },
    tentativeReservations: totals?.tentativeReservations ?? 0,
    occupancy,
    upcoming: items(upcoming),
  };
}
