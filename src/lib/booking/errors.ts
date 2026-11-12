// Errors the booking services throw on purpose. Each one says what happened and
// what to do next in words that can be shown to the owner as they are.
// Anything else that escapes a service (a PostgresError, a TypeError) is a
// fault, not an answer: log it and show a generic message.
//
// Pure: safe to import anywhere.

import { formatDate, type CalendarDate } from '@/lib/dates';
import type { AllocationHolder, DateRange, UnitRef } from './types';

export type BookingErrorKind =
  'validation' | 'not_found' | 'unit_unavailable' | 'invalid_transition' | 'conflict';

export abstract class BookingError extends Error {
  abstract readonly kind: BookingErrorKind;

  // The name is passed in as text: class names do not survive minification.
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

/** Messages by field. Nested fields use dotted paths: `guest.phone`, `unitIds.0`. */
export type FieldErrors = Record<string, string[]>;

/**
 * The input broke a rule. `fieldErrors` is keyed by the input's field names so a
 * form can put each message under its field; `formErrors` are about the input
 * as a whole.
 */
export class ValidationError extends BookingError {
  readonly kind = 'validation' as const;
  readonly fieldErrors: FieldErrors;
  readonly formErrors: string[];

  constructor(fieldErrors: FieldErrors, formErrors: string[] = []) {
    const first = Object.values(fieldErrors).flat()[0] ?? formErrors[0];
    super(
      'ValidationError',
      first ?? 'Some of the details are not valid. Check them and try again.',
    );
    this.fieldErrors = fieldErrors;
    this.formErrors = formErrors;
  }

  /** A validation error about one field. */
  static forField(field: string, message: string): ValidationError {
    return new ValidationError({ [field]: [message] });
  }
}

export type BookingEntity =
  | 'property'
  | 'room type'
  | 'unit'
  | 'guest'
  | 'channel'
  | 'enquiry'
  | 'reservation'
  | 'block'
  | 'rate plan';

/** The record asked for does not exist (or is not of the kind asked for). */
export class NotFoundError extends BookingError {
  readonly kind = 'not_found' as const;
  readonly entity: BookingEntity;
  readonly identifier: string;

  constructor(entity: BookingEntity, identifier: string) {
    super(
      'NotFoundError',
      `That ${entity} could not be found. It may have been removed; go back to the list and try again.`,
    );
    this.entity = entity;
    this.identifier = identifier;
  }
}

function describeHolder(holder: AllocationHolder): string {
  const span = `from ${formatDate(holder.startsOn, 'medium')} to ${formatDate(holder.endsOn, 'medium')}`;
  if (holder.kind === 'reservation' && holder.reservation) {
    const status = holder.reservation.status.replace('_', ' ');
    return `Reservation ${holder.reservation.reference} (${status}) holds it ${span}.`;
  }
  if (holder.kind === 'block') {
    return `It is blocked ${span}${holder.reason ? ` (${holder.reason})` : ''}.`;
  }
  return `Another calendar holds it ${span}.`;
}

function unavailableMessage(
  reason: 'taken' | 'out_of_service',
  unit: UnitRef | null,
  requested: DateRange,
  conflict: AllocationHolder | null,
): string {
  const name = unit?.name ?? 'One of the villas chosen';
  if (reason === 'out_of_service') {
    return `${name} is out of service and cannot take new stays or blocks. Put it back in service, or choose another villa.`;
  }
  const asked = `${formatDate(requested.startsOn, 'medium')} to ${formatDate(requested.endsOn, 'medium')}`;
  const held = conflict ? ` ${describeHolder(conflict)}` : '';
  return `${name} is not free for ${asked}.${held} Choose another villa or change the dates.`;
}

/**
 * A unit cannot take the nights asked for: something already holds one of them,
 * or the unit is out of service. Nothing was saved.
 */
export class UnitUnavailableError extends BookingError {
  readonly kind = 'unit_unavailable' as const;
  readonly reason: 'taken' | 'out_of_service';
  /** The unit that could not be given. Null only if it could not be identified. */
  readonly unit: UnitRef | null;
  /** The nights that were asked for. */
  readonly requested: DateRange;
  /** What holds the unit, earliest first, across all the units asked for. */
  readonly conflicts: AllocationHolder[];

  constructor(details: {
    reason: 'taken' | 'out_of_service';
    unit: UnitRef | null;
    requested: DateRange;
    conflicts?: AllocationHolder[];
  }) {
    const conflicts = details.conflicts ?? [];
    super(
      'UnitUnavailableError',
      unavailableMessage(details.reason, details.unit, details.requested, conflicts[0] ?? null),
    );
    this.reason = details.reason;
    this.unit = details.unit;
    this.requested = details.requested;
    this.conflicts = conflicts;
  }

  /** The first thing in the way, or null when the unit is out of service. */
  get conflict(): AllocationHolder | null {
    return this.conflicts[0] ?? null;
  }

  /** First and last (exclusive) day of the first conflicting hold. */
  get conflictingDates(): { startsOn: CalendarDate; endsOn: CalendarDate } | null {
    const first = this.conflicts[0];
    return first ? { startsOn: first.startsOn, endsOn: first.endsOn } : null;
  }
}

/** The record cannot move from its current status to the one asked for. */
export class InvalidTransitionError extends BookingError {
  readonly kind = 'invalid_transition' as const;
  readonly entity: 'reservation' | 'enquiry';
  readonly from: string;
  readonly to: string;
  /** The statuses the record may move to from where it is. */
  readonly allowed: readonly string[];

  constructor(details: {
    entity: 'reservation' | 'enquiry';
    from: string;
    to: string;
    allowed: readonly string[];
    /** Replaces the default sentence when there is something more useful to say. */
    message?: string;
  }) {
    const label = (status: string) => status.replace('_', ' ');
    const next =
      details.allowed.length > 0
        ? `From "${label(details.from)}" it can become: ${details.allowed.map(label).join(', ')}.`
        : `Nothing can follow "${label(details.from)}".`;
    super(
      'InvalidTransitionError',
      details.message ??
        `This ${details.entity} is "${label(details.from)}" and cannot be changed to "${label(details.to)}". ${next}`,
    );
    this.entity = details.entity;
    this.from = details.from;
    this.to = details.to;
    this.allowed = details.allowed;
  }
}

export type ConflictCode =
  /** The reservation is finished, cancelled or a no-show, so it can no longer be edited. */
  | 'reservation_not_editable'
  /** A reservation holds a unit for part of its stay only; this API cannot move it. */
  | 'reservation_has_split_allocations'
  /** A reservation has no units to hold nights with. */
  | 'reservation_has_no_units'
  /** The stay has not started yet, so it cannot be checked in or marked a no-show. */
  | 'stay_not_started'
  /** The unit still holds stays or blocks from today on. */
  | 'unit_has_future_allocations';

/** The request is valid, but the current state of the data does not allow it. */
export class ConflictError extends BookingError {
  readonly kind = 'conflict' as const;
  readonly code: ConflictCode;
  /** Structured facts about the conflict, for the dashboard to show. */
  readonly details: Record<string, unknown>;

  constructor(code: ConflictCode, message: string, details: Record<string, unknown> = {}) {
    super('ConflictError', message);
    this.code = code;
    this.details = details;
  }
}

const KINDS: ReadonlySet<string> = new Set<BookingErrorKind>([
  'validation',
  'not_found',
  'unit_unavailable',
  'invalid_transition',
  'conflict',
]);

/** The five errors above as one type: checking `kind` then narrows to the class. */
export type AnyBookingError =
  ValidationError | NotFoundError | UnitUnavailableError | InvalidTransitionError | ConflictError;

/**
 * True for the errors above. Also recognises one that was created by another
 * copy of this module (development reloads can load a module twice, and then
 * `instanceof` alone says no).
 */
export function isBookingError(error: unknown): error is AnyBookingError {
  if (error instanceof BookingError) return true;
  if (!(error instanceof Error)) return false;
  const kind = (error as { kind?: unknown }).kind;
  return typeof kind === 'string' && KINDS.has(kind);
}

/** What a server action can safely return to a form: plain data, no stack trace. */
export interface BookingErrorSummary {
  kind: BookingErrorKind;
  message: string;
  fieldErrors: FieldErrors;
  formErrors: string[];
  /** Set for `conflict` errors. */
  code: ConflictCode | null;
}

export function summariseBookingError(error: AnyBookingError): BookingErrorSummary {
  return {
    kind: error.kind,
    message: error.message,
    fieldErrors: error.kind === 'validation' ? error.fieldErrors : {},
    formErrors: error.kind === 'validation' ? error.formErrors : [error.message],
    code: error.kind === 'conflict' ? error.code : null,
  };
}
