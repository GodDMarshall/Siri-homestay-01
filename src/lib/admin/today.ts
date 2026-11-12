import 'server-only';
import type postgres from 'postgres';
import { getDashboardSummary, listReservations } from '@/lib/booking';
import type { DashboardSummary, ReservationListItem } from '@/lib/booking/types';
import type { CalendarDate } from '@/lib/dates';
import { db } from '@/lib/db';
import { emailStatus } from '@/lib/notify/email';
import { countNotifications, listNotifications, type OutboxMessage } from '@/lib/notify/outbox';

// What the Today screen shows, read in one go. The booking core supplies the
// summary; the three small reads it does not provide are written here:
// the enquiries nobody has answered (oldest first), whether the database has
// ever held a booking or an enquiry, and the notices that were not sent.

type Db = postgres.Sql | postgres.TransactionSql;

/** An enquiry still in status "new", with what the list needs to show it. */
export interface WaitingEnquiry {
  id: string;
  reference: string;
  guestName: string;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  adults: number;
  children: number;
  unitsRequested: number;
  /** When the guest sent it. */
  receivedAt: Date;
}

export const WAITING_ENQUIRIES_SHOWN = 6;
export const UNSENT_NOTICES_SHOWN = 4;
const IN_HOUSE_SHOWN = 20;

/**
 * Enquiries nobody has answered yet, the one that has waited longest first.
 * (The booking core lists enquiries newest first, which is the wrong end for
 * "who has not been answered?".)
 */
export async function listWaitingEnquiries(
  limit: number = WAITING_ENQUIRIES_SHOWN,
  sql: Db = db(),
): Promise<WaitingEnquiry[]> {
  const bounded = Math.min(Math.max(1, Math.trunc(limit)), 50);
  return sql<WaitingEnquiry[]>`
    select
      e.id,
      e.reference,
      g.full_name as "guestName",
      e.check_in::text as "checkIn",
      e.check_out::text as "checkOut",
      e.adults,
      e.children,
      e.units_requested as "unitsRequested",
      e.created_at as "receivedAt"
    from app.enquiries e
    join app.guests g on g.id = e.guest_id
    where e.status = 'new'
    order by e.created_at asc, e.id asc
    limit ${bounded}
  `;
}

export interface RecordsEverKept {
  bookings: boolean;
  enquiries: boolean;
  blocks: boolean;
}

/** Whether anything has ever been entered: decides if a new owner sees the first steps. */
export async function recordsEverKept(sql: Db = db()): Promise<RecordsEverKept> {
  const rows = await sql<RecordsEverKept[]>`
    select
      exists (select 1 from app.reservations) as bookings,
      exists (select 1 from app.enquiries) as enquiries,
      exists (select 1 from app.stay_allocations a where a.kind = 'block') as blocks
  `;
  return rows[0] ?? { bookings: false, enquiries: false, blocks: false };
}

export interface UnsentNotices {
  /** Tried and given up. */
  failed: number;
  /** Recorded but not sent, because the website has no email service set up. */
  notSetUp: number;
  /** Waiting for the next attempt. */
  waiting: number;
  /** The latest ones that failed, newest first. */
  latestFailed: OutboxMessage[];
  /** Whether an email service is configured at all. */
  emailConfigured: boolean;
}

export interface TodayView {
  summary: DashboardSummary;
  /** Unanswered enquiries, oldest first (at most six; `summary.newEnquiries` is the full count). */
  waiting: WaitingEnquiry[];
  /** Guests recorded as checked in, in order of arrival. */
  inHouse: ReservationListItem[];
  notices: UnsentNotices;
  /** True while no booking, enquiry or blocked date has ever been entered. */
  firstRun: boolean;
  /** The moment the view was read: "waiting 3 hours" is measured against it. */
  readAt: Date;
}

/** Everything on the Today screen. About ten small queries, run side by side. */
export async function getTodayView(): Promise<TodayView> {
  const [summary, waiting, inHousePage, kept, counts, latestFailed] = await Promise.all([
    getDashboardSummary(),
    listWaitingEnquiries(),
    listReservations({ status: 'checked_in', order: 'check_in_asc', pageSize: IN_HOUSE_SHOWN }),
    recordsEverKept(),
    countNotifications(),
    listNotifications({ status: 'failed', limit: UNSENT_NOTICES_SHOWN }),
  ]);

  return {
    summary,
    waiting,
    inHouse: inHousePage.items,
    notices: {
      failed: counts.failed,
      notSetUp: counts.skipped_not_configured,
      waiting: counts.pending,
      latestFailed,
      emailConfigured: emailStatus().configured,
    },
    firstRun: !kept.bookings && !kept.enquiries && !kept.blocks,
    readAt: new Date(),
  };
}
