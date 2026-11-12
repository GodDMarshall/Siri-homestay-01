// How the dashboard writes money, stays, people and moments in time. Every
// function here is fixed English with no dependence on the server's or the
// browser's locale, so the server, a phone and the tests print the same text.
//
// Pure: safe to import anywhere.

import { normalisePhone } from '@/lib/booking/contact';
import {
  PROPERTY_TIME_ZONE,
  dateInTimeZone,
  daysBetween,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatNights,
  nightsBetween,
  type CalendarDate,
} from '@/lib/dates';

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/** 1234567 as "12,34,567": the last three digits, then pairs, as amounts are written in India. */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  return `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${tail}`;
}

/**
 * Whole paise as rupees: 1200000 is "Rs 12,000", 1250050 is "Rs 12,500.50".
 * Integer arithmetic throughout. Another currency keeps its code in front.
 */
export function formatMoney(amountMinor: number, currency = 'INR'): string {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError(`Not a whole number of paise: ${amountMinor}.`);
  }
  const negative = amountMinor < 0;
  const absolute = Math.abs(amountMinor);
  const whole = Math.trunc(absolute / 100);
  const fraction = absolute % 100;
  const grouped = groupIndian(String(whole));
  const amount = fraction === 0 ? grouped : `${grouped}.${String(fraction).padStart(2, '0')}`;
  const symbol = currency === 'INR' ? 'Rs' : currency.toUpperCase().slice(0, 3);
  return `${negative ? '-' : ''}${symbol} ${amount}`;
}

/** Whole paise as the text of an amount field: 1200000 is "12000", 1250050 is "12500.50". */
export function minorToRupeesInput(amountMinor: number | null | undefined): string {
  if (amountMinor === null || amountMinor === undefined) return '';
  const whole = Math.trunc(amountMinor / 100);
  const fraction = Math.abs(amountMinor % 100);
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Stays and people
// ---------------------------------------------------------------------------

/** A stay in words: "Fri 12 Feb to Sun 14 Feb 2027, 2 nights". The last day is the day of leaving. */
export function formatStay(checkIn: CalendarDate, checkOut: CalendarDate): string {
  return `${formatDateRange(checkIn, checkOut)}, ${formatNights(nightsBetween(checkIn, checkOut))}`;
}

/** "2 adults", "2 adults, 1 child", "1 adult, 3 children". */
export function formatGuestCount(adults: number, children = 0): string {
  const grownUps = `${adults} ${adults === 1 ? 'adult' : 'adults'}`;
  if (children <= 0) return grownUps;
  return `${grownUps}, ${children} ${children === 1 ? 'child' : 'children'}`;
}

/** "1 villa", "3 villas". */
export function formatVillaCount(count: number): string {
  return `${count} ${count === 1 ? 'villa' : 'villas'}`;
}

/** The villas of a booking by name: "Villa 1", "Villa 1 and Villa 3", "Villa 1, Villa 2 and Villa 4". */
export function formatVillaNames(units: ReadonlyArray<{ name: string }>): string {
  const names = units.map((unit) => unit.name);
  if (names.length === 0) return 'No villa';
  if (names.length === 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/**
 * The address for a `tel:` link, or null when the number cannot be dialled as
 * written. A number without a country code is read as Indian.
 */
export function telHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const normalised = normalisePhone(phone);
  return normalised && normalised.startsWith('+') ? `tel:${normalised}` : null;
}

/** One plain address: nothing that could add a second recipient, a header or a query to the link. */
const PLAIN_ADDRESS =
  /^[^\s@<>,;:"()[\]\\?&#%]+@[^\s@<>,;:"()[\]\\?&#%]+\.[^\s@<>,;:"()[\]\\?&#%]+$/;

/** The address for a `mailto:` link, or null when there is no usable address. */
export function mailtoHref(email: string | null | undefined): string | null {
  const address = email?.trim();
  if (!address || !PLAIN_ADDRESS.test(address)) return null;
  return `mailto:${address}`;
}

// ---------------------------------------------------------------------------
// Days and moments, relative to now
// ---------------------------------------------------------------------------

/**
 * A stay date relative to today at the property: "today", "tomorrow",
 * "yesterday", "in 5 days", "5 days ago". Both arguments are calendar days, so
 * the answer changes at midnight in Asia/Kolkata and at no other moment.
 */
export function formatRelativeDay(date: CalendarDate, today: CalendarDate): string {
  const days = daysBetween(today, date);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

function clock(instant: Date, timeZone: string): string {
  // formatDateTime gives "12 Nov 2026, 14:05": the time is what follows the comma.
  const text = formatDateTime(instant, timeZone);
  return text.slice(text.lastIndexOf(',') + 2);
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

/**
 * When something happened, as a person would say it at the property:
 *
 *   under a minute      "just now"
 *   under an hour       "25 minutes ago"
 *   earlier today       "3 hours ago"
 *   the day before      "yesterday, 21:40"
 *   within the week     "3 days ago"
 *   before that         "4 Nov 2026"
 *
 * "Today" and "yesterday" are calendar days in the property's time zone, not
 * stretches of 24 hours: something from 23:50 is "yesterday" at 08:00, and
 * still "20 minutes ago" at ten past midnight.
 */
export function formatRelativeTime(
  instant: Date,
  now: Date,
  timeZone: string = PROPERTY_TIME_ZONE,
): string {
  const elapsedMs = now.getTime() - instant.getTime();
  if (elapsedMs < 0) return formatDateTime(instant, timeZone);
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;

  const days = daysBetween(dateInTimeZone(instant, timeZone), dateInTimeZone(now, timeZone));
  if (days === 0) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
  if (days === 1) return `yesterday, ${clock(instant, timeZone)}`;
  if (days < 7) return `${days} days ago`;
  return formatDate(dateInTimeZone(instant, timeZone), 'medium');
}

/**
 * How long something has been waiting: "under a minute", "25 minutes",
 * "3 hours", "2 days". Elapsed time, because a guest who wrote at 23:00 has
 * waited nine hours at 08:00, not "a day".
 */
export function formatWaiting(since: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return plural(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, 'hour');
  return plural(Math.floor(hours / 24), 'day');
}

/** The exact moment at the property, for a tooltip or a detail line: "12 Nov 2026, 14:05". */
export function formatExactTime(instant: Date, timeZone: string = PROPERTY_TIME_ZONE): string {
  return formatDateTime(instant, timeZone);
}
