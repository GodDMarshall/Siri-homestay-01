// Small helpers for calendar dates written 'YYYY-MM-DD'.
//
// The channel boundaries and the notification templates need a handful of
// date-only operations and must not depend on the booking code, so they are
// kept here. A stay date is a calendar day at the property, not an instant: it
// is never passed through `new Date(string)` or read with local-time getters.
// The arithmetic below uses UTC midnight purely as a day counter.

/** A calendar date, 'YYYY-MM-DD'. */
export type DateOnly = string;

/** A run of nights: `startsOn` is the first night, `endsOn` is exclusive. */
export interface DateRange {
  startsOn: DateOnly;
  endsOn: DateOnly;
}

const SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function toDayNumber(value: string): number | null {
  const match = SHAPE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  // 2027-02-30 would roll over into March: refuse it.
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return time / DAY_MS;
}

function fromDayNumber(dayNumber: number): DateOnly {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

function dayNumber(value: DateOnly): number {
  const number = toDayNumber(value);
  if (number === null) {
    throw new Error(`"${value}" is not a calendar date in the form YYYY-MM-DD.`);
  }
  return number;
}

/** True for a real calendar date written 'YYYY-MM-DD'. */
export function isDateOnly(value: unknown): value is DateOnly {
  return typeof value === 'string' && toDayNumber(value) !== null;
}

export function addDays(date: DateOnly, days: number): DateOnly {
  return fromDayNumber(dayNumber(date) + days);
}

/** Whole days from `from` to `to`: positive when `to` is later. */
export function daysBetween(from: DateOnly, to: DateOnly): number {
  return dayNumber(to) - dayNumber(from);
}

/** True when the range is two real dates with the end after the start. */
export function isValidRange(range: DateRange): boolean {
  const start = toDayNumber(range.startsOn);
  const end = toDayNumber(range.endsOn);
  return start !== null && end !== null && end > start;
}

/** 'YYYY-MM-DD' to the iCalendar basic form 'YYYYMMDD'. */
export function toCompactDate(date: DateOnly): string {
  dayNumber(date);
  return date.replaceAll('-', '');
}

/** 'YYYYMMDD' to 'YYYY-MM-DD', or null when it is not a real date. */
export function fromCompactDate(value: string): DateOnly | null {
  if (!/^\d{8}$/.test(value)) return null;
  const date = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  return toDayNumber(date) === null ? null : date;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** 'Friday, 12 March 2027': the form used in messages to guests and the owner. */
export function formatLongDate(date: DateOnly): string {
  const value = new Date(dayNumber(date) * DAY_MS);
  const weekday = WEEKDAYS[value.getUTCDay()];
  const month = MONTHS[value.getUTCMonth()];
  return `${weekday}, ${value.getUTCDate()} ${month} ${value.getUTCFullYear()}`;
}

/** '12 Mar 2027': the short form used in subject lines. */
export function formatShortDate(date: DateOnly): string {
  const value = new Date(dayNumber(date) * DAY_MS);
  const month = MONTHS[value.getUTCMonth()]?.slice(0, 3);
  return `${value.getUTCDate()} ${month} ${value.getUTCFullYear()}`;
}
