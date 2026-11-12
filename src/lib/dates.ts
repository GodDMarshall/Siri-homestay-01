// Calendar dates for stays, as 'YYYY-MM-DD' strings.
//
// A stay date is a day on the calendar at the property (Asia/Kolkata), not a
// moment in time. Putting one through `new Date(string)` and local getters moves
// it by a day for anyone west of UTC, so nothing here builds a Date from a stay
// date: the arithmetic runs on whole day numbers. The only place a clock is read
// is `todayInTimeZone`, and it asks Intl for the calendar day in a named zone.
//
// Ranges are half-open everywhere: a stay from 1 March to 3 March holds the
// nights of 1 and 2 March.
//
// This module is pure and safe to import from client components.

/** A calendar day, `'YYYY-MM-DD'`. */
export type CalendarDate = string;

/** A calendar month, `'YYYY-MM'`. */
export type YearMonth = string;

/** 0 is Sunday, 6 is Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface DateParts {
  year: number;
  /** 1 to 12. */
  month: number;
  /** 1 to 31. */
  day: number;
}

export const PROPERTY_TIME_ZONE = 'Asia/Kolkata';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;
const MIN_YEAR = 1;
const MAX_YEAR = 9999;

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
const MONTHS_LONG = [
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
] as const;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

// ---------------------------------------------------------------------------
// Validating and parsing
// ---------------------------------------------------------------------------

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month; `month` is 1 to 12. */
export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Not a month: ${year}-${month}.`);
  }
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** The parts of a `'YYYY-MM-DD'` string, or null when it is not a real calendar day. */
export function parseDate(value: unknown): DateParts | null {
  if (typeof value !== 'string') return null;
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < MIN_YEAR || month < 1 || month > 12 || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** True for a `'YYYY-MM-DD'` string that names a real day (so not 30 February). */
export function isValidDate(value: unknown): value is CalendarDate {
  return parseDate(value) !== null;
}

function partsOf(date: CalendarDate): DateParts {
  const parts = parseDate(date);
  if (!parts) {
    throw new RangeError(`Not a calendar date (expected YYYY-MM-DD): ${JSON.stringify(date)}.`);
  }
  return parts;
}

/** Returns the date unchanged, or throws a RangeError when it is not a calendar date. */
export function assertDate(value: unknown): CalendarDate {
  if (!isValidDate(value)) {
    throw new RangeError(`Not a calendar date (expected YYYY-MM-DD): ${JSON.stringify(value)}.`);
  }
  return value;
}

/** Builds a date string, checking that the parts name a real day. */
export function toDateString(parts: DateParts): CalendarDate {
  const { year, month, day } = parts;
  const valid =
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= MIN_YEAR &&
    year <= MAX_YEAR &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month);
  if (!valid) {
    throw new RangeError(`Not a calendar date: ${year}-${month}-${day}.`);
  }
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

// ---------------------------------------------------------------------------
// Day numbers (days since 1 January 1970 in the proleptic Gregorian calendar)
// ---------------------------------------------------------------------------

/** Whole days from 1970-01-01 to the date. Earlier dates are negative. */
export function toDayNumber(date: CalendarDate): number {
  const { year, month, day } = partsOf(date);
  // Count years from 1 March, so that the leap day is the last day of the year.
  const y = month <= 2 ? year - 1 : year;
  const era = floorDiv(y, 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = floorDiv(153 * (month + (month > 2 ? -3 : 9)) + 2, 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100) + dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
}

/** The date a number of whole days after 1970-01-01. */
export function fromDayNumber(dayNumber: number): CalendarDate {
  if (!Number.isInteger(dayNumber)) {
    throw new RangeError(`Not a whole number of days: ${dayNumber}.`);
  }
  const z = dayNumber + 719_468;
  const era = floorDiv(z, 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = floorDiv(
    dayOfEra - floorDiv(dayOfEra, 1460) + floorDiv(dayOfEra, 36_524) - floorDiv(dayOfEra, 146_096),
    365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100));
  const monthIndex = floorDiv(5 * dayOfYear + 2, 153);
  const day = dayOfYear - floorDiv(153 * monthIndex + 2, 5) + 1;
  const month = monthIndex < 10 ? monthIndex + 3 : monthIndex - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`Date out of range (year ${year}).`);
  }
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

// ---------------------------------------------------------------------------
// Arithmetic and comparison
// ---------------------------------------------------------------------------

/** The date `days` after `date` (before it, when `days` is negative). */
export function addDays(date: CalendarDate, days: number): CalendarDate {
  if (!Number.isInteger(days)) {
    throw new RangeError(`Not a whole number of days: ${days}.`);
  }
  return fromDayNumber(toDayNumber(date) + days);
}

/** Whole days from `from` to `to`: positive when `to` is later. */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

/**
 * Nights of a stay: check-out is exclusive, so 1 March to 3 March is 2 nights.
 * Zero or negative when check-out is not after check-in.
 */
export function nightsBetween(checkIn: CalendarDate, checkOut: CalendarDate): number {
  return daysBetween(checkIn, checkOut);
}

/** -1 when `a` is earlier than `b`, 1 when later, 0 when the same day. */
export function compareDates(a: CalendarDate, b: CalendarDate): -1 | 0 | 1 {
  const difference = toDayNumber(a) - toDayNumber(b);
  return difference < 0 ? -1 : difference > 0 ? 1 : 0;
}

export function isBefore(a: CalendarDate, b: CalendarDate): boolean {
  return compareDates(a, b) < 0;
}

export function isAfter(a: CalendarDate, b: CalendarDate): boolean {
  return compareDates(a, b) > 0;
}

export function isSameDate(a: CalendarDate, b: CalendarDate): boolean {
  return compareDates(a, b) === 0;
}

export function earliest(a: CalendarDate, b: CalendarDate): CalendarDate {
  return compareDates(a, b) <= 0 ? a : b;
}

export function latest(a: CalendarDate, b: CalendarDate): CalendarDate {
  return compareDates(a, b) >= 0 ? a : b;
}

/** True when `date` lies in the half-open range: `start <= date < endExclusive`. */
export function isDateInRange(
  date: CalendarDate,
  start: CalendarDate,
  endExclusive: CalendarDate,
): boolean {
  const day = toDayNumber(date);
  return day >= toDayNumber(start) && day < toDayNumber(endExclusive);
}

/**
 * True when two half-open ranges share at least one night. A stay that ends on
 * the day another begins does not overlap it.
 */
export function rangesOverlap(
  startA: CalendarDate,
  endExclusiveA: CalendarDate,
  startB: CalendarDate,
  endExclusiveB: CalendarDate,
): boolean {
  return (
    toDayNumber(startA) < toDayNumber(endExclusiveB) &&
    toDayNumber(startB) < toDayNumber(endExclusiveA)
  );
}

/** 0 is Sunday, 6 is Saturday. */
export function weekdayOf(date: CalendarDate): Weekday {
  // 1970-01-01 was a Thursday.
  const weekday = (((toDayNumber(date) + 4) % 7) + 7) % 7;
  return weekday as Weekday;
}

// ---------------------------------------------------------------------------
// Iterating a range
// ---------------------------------------------------------------------------

/** Yields every day from `start` up to, not including, `endExclusive`. */
export function* iterateDates(
  start: CalendarDate,
  endExclusive: CalendarDate,
): Generator<CalendarDate, void, undefined> {
  const end = toDayNumber(endExclusive);
  for (let day = toDayNumber(start); day < end; day += 1) {
    yield fromDayNumber(day);
  }
}

/**
 * Every day from `start` up to, not including, `endExclusive`: for a stay, the
 * nights it holds. Empty when the range is empty or reversed.
 */
export function eachDate(start: CalendarDate, endExclusive: CalendarDate): CalendarDate[] {
  return Array.from(iterateDates(start, endExclusive));
}

// ---------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    zoneFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function zoneParts(instant: Date, timeZone: string): Record<string, number> {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError('Not a valid instant.');
  }
  const parts: Record<string, number> = {};
  for (const part of zoneFormatter(timeZone).formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts;
}

/** The calendar day it is in a time zone at a given instant. */
export function dateInTimeZone(instant: Date, timeZone: string = PROPERTY_TIME_ZONE): CalendarDate {
  const parts = zoneParts(instant, timeZone);
  return toDateString({
    year: parts.year ?? Number.NaN,
    month: parts.month ?? Number.NaN,
    day: parts.day ?? Number.NaN,
  });
}

/** Today at the property (Asia/Kolkata unless another zone is given). */
export function todayInTimeZone(
  timeZone: string = PROPERTY_TIME_ZONE,
  now: Date = new Date(),
): CalendarDate {
  return dateInTimeZone(now, timeZone);
}

// ---------------------------------------------------------------------------
// Display (en-IN)
// ---------------------------------------------------------------------------

/**
 * - `weekday`: `Sun 14 Feb 2027` (the default)
 * - `medium`: `14 Feb 2027`
 * - `long`: `Sunday, 14 February 2027`
 * - `short`: `14 Feb`
 * - `weekday-short`: `Sun 14 Feb`
 */
export type DateStyle = 'weekday' | 'medium' | 'long' | 'short' | 'weekday-short';

/**
 * A date for people, day before month as written in India. The words are fixed
 * here instead of coming from Intl, so the server, every browser and the tests
 * print exactly the same text.
 */
export function formatDate(date: CalendarDate, style: DateStyle = 'weekday'): string {
  const { year, month, day } = partsOf(date);
  const weekday = weekdayOf(date);
  const shortMonth = MONTHS_SHORT[month - 1];
  switch (style) {
    case 'medium':
      return `${day} ${shortMonth} ${year}`;
    case 'long':
      return `${WEEKDAYS_LONG[weekday]}, ${day} ${MONTHS_LONG[month - 1]} ${year}`;
    case 'short':
      return `${day} ${shortMonth}`;
    case 'weekday-short':
      return `${WEEKDAYS_SHORT[weekday]} ${day} ${shortMonth}`;
    case 'weekday':
      return `${WEEKDAYS_SHORT[weekday]} ${day} ${shortMonth} ${year}`;
  }
}

/**
 * A stay or a block as text: `Sun 14 Feb to Tue 16 Feb 2027`. The year is given
 * once when both days fall in the same year.
 */
export function formatDateRange(start: CalendarDate, end: CalendarDate): string {
  const sameYear = partsOf(start).year === partsOf(end).year;
  const first = formatDate(start, sameYear ? 'weekday-short' : 'weekday');
  return `${first} to ${formatDate(end, 'weekday')}`;
}

/** `1 night`, `3 nights`. */
export function formatNights(nights: number): string {
  return `${nights} ${nights === 1 ? 'night' : 'nights'}`;
}

/** An instant as date and time in a zone: `12 Nov 2026, 14:05`. */
export function formatDateTime(instant: Date, timeZone: string = PROPERTY_TIME_ZONE): string {
  const parts = zoneParts(instant, timeZone);
  const date = formatDate(dateInTimeZone(instant, timeZone), 'medium');
  return `${date}, ${pad(parts.hour ?? 0, 2)}:${pad(parts.minute ?? 0, 2)}`;
}

// ---------------------------------------------------------------------------
// Months and calendar grids
// ---------------------------------------------------------------------------

function monthPartsOf(month: YearMonth): { year: number; month: number } {
  const match = typeof month === 'string' ? MONTH_PATTERN.exec(month) : null;
  const year = match ? Number(match[1]) : Number.NaN;
  const monthNumber = match ? Number(match[2]) : Number.NaN;
  if (!match || year < MIN_YEAR || monthNumber < 1 || monthNumber > 12) {
    throw new RangeError(`Not a calendar month (expected YYYY-MM): ${JSON.stringify(month)}.`);
  }
  return { year, month: monthNumber };
}

/** True for a `'YYYY-MM'` string that names a real month. */
export function isValidMonth(value: unknown): value is YearMonth {
  if (typeof value !== 'string') return false;
  const match = MONTH_PATTERN.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return Number(match[1]) >= MIN_YEAR && month >= 1 && month <= 12;
}

/** The month a date falls in: `'2027-02-14'` gives `'2027-02'`. */
export function monthOf(date: CalendarDate): YearMonth {
  const { year, month } = partsOf(date);
  return `${pad(year, 4)}-${pad(month, 2)}`;
}

export function firstDayOfMonth(month: YearMonth): CalendarDate {
  const parts = monthPartsOf(month);
  return toDateString({ year: parts.year, month: parts.month, day: 1 });
}

export function lastDayOfMonth(month: YearMonth): CalendarDate {
  const parts = monthPartsOf(month);
  return toDateString({
    year: parts.year,
    month: parts.month,
    day: daysInMonth(parts.year, parts.month),
  });
}

/** The month `count` months after `month` (before it, when negative). */
export function addMonths(month: YearMonth, count: number): YearMonth {
  if (!Number.isInteger(count)) {
    throw new RangeError(`Not a whole number of months: ${count}.`);
  }
  const parts = monthPartsOf(month);
  const index = parts.year * 12 + (parts.month - 1) + count;
  const year = floorDiv(index, 12);
  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`Month out of range (year ${year}).`);
  }
  return `${pad(year, 4)}-${pad(index - year * 12 + 1, 2)}`;
}

/**
 * The half-open range that covers a month: its first day and the first day of
 * the next month. Ready to pass to an availability or calendar query.
 */
export function monthRange(month: YearMonth): { startsOn: CalendarDate; endsOn: CalendarDate } {
  return { startsOn: firstDayOfMonth(month), endsOn: firstDayOfMonth(addMonths(month, 1)) };
}

/** `February 2027`. */
export function formatMonth(month: YearMonth): string {
  const parts = monthPartsOf(month);
  return `${MONTHS_LONG[parts.month - 1]} ${parts.year}`;
}

export interface MonthGridDay {
  date: CalendarDate;
  /** Day of the month, 1 to 31. */
  day: number;
  weekday: Weekday;
  /** False for the days of the neighbouring months that fill the first and last week. */
  inMonth: boolean;
}

export interface MonthGrid {
  month: YearMonth;
  /** Column headings, starting on `weekStartsOn`. */
  weekdays: { weekday: Weekday; short: string; long: string }[];
  /** Whole weeks, seven days each. */
  weeks: MonthGridDay[][];
}

/** The column headings of a calendar whose weeks start on `weekStartsOn`. */
export function weekdayLabels(
  weekStartsOn: Weekday = 1,
): { weekday: Weekday; short: string; long: string }[] {
  return Array.from({ length: 7 }, (_, index) => {
    const weekday = ((weekStartsOn + index) % 7) as Weekday;
    return { weekday, short: WEEKDAYS_SHORT[weekday], long: WEEKDAYS_LONG[weekday] };
  });
}

/**
 * The weeks to draw for a month view. Weeks start on Monday unless told
 * otherwise; the first and last week are filled with the neighbouring days.
 */
export function monthGrid(month: YearMonth, options: { weekStartsOn?: Weekday } = {}): MonthGrid {
  const weekStartsOn = options.weekStartsOn ?? 1;
  const first = firstDayOfMonth(month);
  const last = lastDayOfMonth(month);
  const lead = (weekdayOf(first) - weekStartsOn + 7) % 7;
  const trail = (weekStartsOn + 6 - weekdayOf(last) + 7) % 7;
  const gridStart = toDayNumber(first) - lead;
  const gridEnd = toDayNumber(last) + trail;

  const weeks: MonthGridDay[][] = [];
  let week: MonthGridDay[] = [];
  for (let dayNumber = gridStart; dayNumber <= gridEnd; dayNumber += 1) {
    const date = fromDayNumber(dayNumber);
    week.push({
      date,
      day: partsOf(date).day,
      weekday: weekdayOf(date),
      inMonth: monthOf(date) === month,
    });
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  return { month, weekdays: weekdayLabels(weekStartsOn), weeks };
}
