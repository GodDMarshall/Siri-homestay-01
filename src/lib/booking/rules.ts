// Rules about a stay that the database leaves to the application
// (docs/DATABASE.md, section 13), written as plain functions so they can be
// tested without a database and reused by a form for early feedback.
//
// Pure: safe to import anywhere.

import { addDays, compareDates, formatDate, nightsBetween, type CalendarDate } from '@/lib/dates';
import type { FieldErrors } from './errors';

/** The database allows 1 to 20 units in one enquiry (`enquiries_units_requested_check`). */
export const MAX_UNITS_PER_REQUEST = 20;

/** Longest stay the owner can enter by hand. Website enquiries follow the property's own limit. */
export const MAX_RESERVATION_NIGHTS = 365;

/** How far ahead the owner can enter a stay: a guard against a mistyped year. */
export const MAX_RESERVATION_DAYS_AHEAD = 1095;

/** Earliest check-in the owner can enter: a guard against a mistyped year. */
export const EARLIEST_RESERVATION_DATE: CalendarDate = '2000-01-01';

/** Longest block the owner can enter in one go. */
export const MAX_BLOCK_NIGHTS = 731;

/** The settings of `app.properties` that limit a website enquiry. */
export interface EnquiryLimits {
  minNights: number;
  maxNights: number;
  bookingWindowDays: number;
  maxGuestsPerEnquiry: number;
}

export interface EnquiryStay {
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  adults: number;
  children: number;
  unitsRequested: number;
}

export interface EnquiryRuleContext {
  /** Today at the property. */
  today: CalendarDate;
  /** Units in service that the enquiry could be for (all of them, or those of one room type). */
  requestableUnits: number;
}

function push(errors: FieldErrors, field: string, message: string): void {
  (errors[field] ??= []).push(message);
}

function nights(count: number): string {
  return `${count} ${count === 1 ? 'night' : 'nights'}`;
}

/** The last day a website enquiry may ask to arrive on. */
export function latestEnquiryCheckIn(today: CalendarDate, limits: EnquiryLimits): CalendarDate {
  return addDays(today, limits.bookingWindowDays);
}

/**
 * Checks a website enquiry against the property's limits. Returns messages by
 * field (`checkIn`, `checkOut`, `adults`, `unitsRequested`); empty when the stay
 * is acceptable. The dates must already be valid calendar dates.
 *
 * These rules decide whether an enquiry can be sent. They say nothing about
 * whether the dates are free: an enquiry never holds nights.
 */
export function checkEnquiryStay(
  stay: EnquiryStay,
  limits: EnquiryLimits,
  context: EnquiryRuleContext,
): FieldErrors {
  const errors: FieldErrors = {};

  if (compareDates(stay.checkIn, context.today) < 0) {
    push(errors, 'checkIn', 'Check-in cannot be in the past. Choose today or a later date.');
  } else {
    const latest = latestEnquiryCheckIn(context.today, limits);
    if (compareDates(stay.checkIn, latest) > 0) {
      push(
        errors,
        'checkIn',
        `We take enquiries up to ${limits.bookingWindowDays} days ahead. Choose a check-in on or before ${formatDate(latest, 'medium')}.`,
      );
    }
  }

  const stayNights = nightsBetween(stay.checkIn, stay.checkOut);
  if (stayNights <= 0) {
    push(errors, 'checkOut', 'Check-out must be after check-in.');
  } else if (stayNights < limits.minNights) {
    push(
      errors,
      'checkOut',
      `The shortest stay is ${nights(limits.minNights)}. Choose a later check-out.`,
    );
  } else if (stayNights > limits.maxNights) {
    push(
      errors,
      'checkOut',
      `The longest stay we take through this form is ${nights(limits.maxNights)}. For a longer stay, please phone us.`,
    );
  }

  if (stay.adults + stay.children > limits.maxGuestsPerEnquiry) {
    push(
      errors,
      'adults',
      `One enquiry can cover up to ${limits.maxGuestsPerEnquiry} guests. For a larger group, please phone us.`,
    );
  }

  const mostUnits = Math.min(context.requestableUnits, MAX_UNITS_PER_REQUEST);
  if (mostUnits < 1) {
    push(
      errors,
      'unitsRequested',
      'This form cannot take an enquiry at the moment. Please phone us instead.',
    );
  } else if (stay.unitsRequested > mostUnits) {
    push(
      errors,
      'unitsRequested',
      mostUnits === 1
        ? 'You can ask for 1 villa in one enquiry.'
        : `You can ask for up to ${mostUnits} villas in one enquiry.`,
    );
  }

  return errors;
}

/**
 * Checks the dates of a stay the owner enters by hand. Past dates are allowed
 * (a walk-in from last night still has to be recorded); the limits only catch
 * slips such as a mistyped year. Returns messages by field.
 */
export function checkReservationDates(
  stay: { checkIn: CalendarDate; checkOut: CalendarDate },
  today: CalendarDate,
): FieldErrors {
  const errors: FieldErrors = {};
  const stayNights = nightsBetween(stay.checkIn, stay.checkOut);
  if (stayNights <= 0) {
    push(errors, 'checkOut', 'Check-out must be after check-in.');
  } else if (stayNights > MAX_RESERVATION_NIGHTS) {
    push(
      errors,
      'checkOut',
      `A stay can be at most ${MAX_RESERVATION_NIGHTS} nights. Check the dates.`,
    );
  }
  if (compareDates(stay.checkIn, EARLIEST_RESERVATION_DATE) < 0) {
    push(errors, 'checkIn', 'That check-in date is too far in the past. Check the year.');
  } else if (compareDates(stay.checkIn, addDays(today, MAX_RESERVATION_DAYS_AHEAD)) > 0) {
    push(errors, 'checkIn', 'That check-in date is more than three years away. Check the year.');
  }
  return errors;
}

/** Checks the dates of an owner block. Returns messages by field. */
export function checkBlockDates(range: {
  startsOn: CalendarDate;
  endsOn: CalendarDate;
}): FieldErrors {
  const errors: FieldErrors = {};
  const blockNights = nightsBetween(range.startsOn, range.endsOn);
  if (blockNights <= 0) {
    push(errors, 'endsOn', 'The block must end after it starts.');
  } else if (blockNights > MAX_BLOCK_NIGHTS) {
    push(
      errors,
      'endsOn',
      `A block can cover at most ${MAX_BLOCK_NIGHTS} nights. Enter a shorter one.`,
    );
  }
  if (compareDates(range.startsOn, EARLIEST_RESERVATION_DATE) < 0) {
    push(errors, 'startsOn', 'That start date is too far in the past. Check the year.');
  }
  return errors;
}
