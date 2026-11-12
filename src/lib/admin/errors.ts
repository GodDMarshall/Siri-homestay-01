// Turns a refusal of the booking core into what a form shows: one message in
// the dashboard's own words (what happened, that nothing was saved, what to do
// next), the lines of detail that help, and the messages that belong under
// fields.
//
// The booking core speaks of reservations and units; the dashboard says
// bookings and villas. This is the one place where that translation is made.
//
// Pure: safe to import anywhere, and unit-tested.

import type { AnyBookingError, BookingEntity } from '@/lib/booking/errors';
import type { AllocationHolder } from '@/lib/booking/types';
import { formatDateRange } from '@/lib/dates';
import type { FieldErrors } from './form-state';
import {
  BOOKING_STATUS_LABELS,
  ENQUIRY_STATUS_LABELS,
  statusLabelOf,
  type StatusLabel,
} from './labels';

export interface RefusalDescription {
  message: string;
  details: string[];
  fieldErrors: FieldErrors;
  /** `validation`, `not_found`, `unit_unavailable`, `invalid_transition`, or the conflict's own code. */
  code: string;
}

const RECORD_WORDS: Readonly<Record<BookingEntity, string>> = {
  reservation: 'booking',
  enquiry: 'enquiry',
  guest: 'guest',
  unit: 'villa',
  'room type': 'villa type',
  block: 'set of blocked dates',
  'rate plan': 'rate',
  property: 'homestay record',
  channel: 'booking source',
};

/** The core's sentences, with its words for records replaced by the dashboard's. */
export function inDashboardWords(text: string): string {
  return text
    .replace(/\bReservations\b/g, 'Bookings')
    .replace(/\breservations\b/g, 'bookings')
    .replace(/\bReservation\b/g, 'Booking')
    .replace(/\breservation\b/g, 'booking')
    .replace(/\bRate plan\b/g, 'Rate')
    .replace(/\brate plan\b/g, 'rate')
    .replace(/\bRoom type\b/g, 'Villa type')
    .replace(/\broom type\b/g, 'villa type');
}

function statusTable(entity: 'reservation' | 'enquiry'): Readonly<Record<string, StatusLabel>> {
  return entity === 'reservation' ? BOOKING_STATUS_LABELS : ENQUIRY_STATUS_LABELS;
}

function joinWithOr(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1] ?? ''}`;
}

/** One line saying what holds a villa and when, with the guest's name: the owner may know it. */
export function describeHolder(holder: AllocationHolder): string {
  const when = formatDateRange(holder.startsOn, holder.endsOn);
  if (holder.kind === 'reservation' && holder.reservation) {
    const status = statusLabelOf(BOOKING_STATUS_LABELS, holder.reservation.status);
    return `${holder.unit.name}: booking ${holder.reservation.reference} for ${holder.reservation.guestName} (${status}), ${when}.`;
  }
  if (holder.kind === 'block') {
    return `${holder.unit.name}: blocked ${when}${holder.reason ? ` (${holder.reason})` : ''}.`;
  }
  return `${holder.unit.name}: held by another calendar, ${when}.`;
}

function holdersOf(value: unknown): AllocationHolder[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is AllocationHolder =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as AllocationHolder).startsOn === 'string' &&
      typeof (item as AllocationHolder).endsOn === 'string' &&
      typeof (item as AllocationHolder).unit?.name === 'string',
  );
}

const DEFAULT_TRANSITION_OPENING = /^This (reservation|enquiry) is "/;

/**
 * What to show for an error the booking core threw on purpose. Use it through
 * `adminAction`, which calls it for you; call it directly only in an action
 * that cannot use the wrapper.
 */
export function describeBookingError(error: AnyBookingError): RefusalDescription {
  switch (error.kind) {
    case 'validation': {
      const hasFieldErrors = Object.keys(error.fieldErrors).length > 0;
      const fieldErrors: FieldErrors = {};
      for (const [field, messages] of Object.entries(error.fieldErrors)) {
        fieldErrors[field] = messages.map(inDashboardWords);
      }
      const message =
        error.formErrors[0] ??
        (hasFieldErrors
          ? 'Nothing was saved yet. Please check the details marked below and try again.'
          : 'Nothing was saved: some of the details are not valid. Check them and try again.');
      return {
        message: inDashboardWords(message),
        details: error.formErrors.slice(1).map(inDashboardWords),
        fieldErrors,
        code: 'validation',
      };
    }

    case 'not_found': {
      const record = RECORD_WORDS[error.entity] ?? 'record';
      return {
        message: `That ${record} could not be found. It may have been removed, or this page is out of date. Go back to the list and open it again.`,
        details: [],
        fieldErrors: {},
        code: 'not_found',
      };
    }

    case 'unit_unavailable': {
      const villa = error.unit?.name ?? 'One of the villas chosen';
      if (error.reason === 'out_of_service') {
        return {
          message: `${villa} is out of service, so it cannot take new bookings or blocked dates. Nothing was saved. Choose another villa, or put it back in service on the Villas page first.`,
          details: [],
          fieldErrors: {},
          code: 'unit_unavailable',
        };
      }
      const asked = formatDateRange(error.requested.startsOn, error.requested.endsOn);
      return {
        message: `${villa} is not free for ${asked}. Nothing was saved. Choose another villa or change the dates.`,
        details: error.conflicts.map(describeHolder),
        fieldErrors: {},
        code: 'unit_unavailable',
      };
    }

    case 'invalid_transition': {
      // The core sometimes supplies a sentence of its own that says more than the table can.
      if (!DEFAULT_TRANSITION_OPENING.test(error.message)) {
        return {
          message: `${inDashboardWords(error.message)} Nothing was changed.`,
          details: [],
          fieldErrors: {},
          code: 'invalid_transition',
        };
      }
      const record = error.entity === 'reservation' ? 'booking' : 'enquiry';
      const table = statusTable(error.entity);
      const from = statusLabelOf(table, error.from);
      const to = statusLabelOf(table, error.to);
      const next = error.allowed.map((status) => `"${statusLabelOf(table, status)}"`);
      const options =
        next.length > 0
          ? `From "${from}" it can only become ${joinWithOr(next)}.`
          : `Nothing can follow "${from}".`;
      return {
        message: `This ${record} is now "${from}", so it cannot be changed to "${to}". ${options} Nothing was changed: someone may have updated it since this page was opened.`,
        details: [],
        fieldErrors: {},
        code: 'invalid_transition',
      };
    }

    case 'conflict': {
      return {
        message: inDashboardWords(error.message),
        details: holdersOf(error.details.heldAllocations).map(describeHolder),
        fieldErrors: {},
        code: error.code,
      };
    }
  }
}
