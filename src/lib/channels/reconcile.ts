// What an inbound external reservation means for the local record.
//
// A pure decision: it reads nothing and writes nothing. A Phase 2 sync service
// looks up the local reservation with the same source channel and external
// reference, asks the availability provider how many units are free, calls
// `reconcileExternalReservation`, then carries out the decision through the
// booking service and logs it (sync-log.ts). A `conflict` is never resolved
// automatically: it is logged as a sync event and shown to the owner.

import { isValidRange, type DateOnly } from './date-only';
import type { ExternalReservation } from './types';

export type LocalReservationStatus =
  'tentative' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show';

/** The local reservation that carries the same channel and external reference. */
export interface LocalReservationSnapshot {
  id: string;
  status: LocalReservationStatus;
  checkIn: DateOnly;
  /** Exclusive. */
  checkOut: DateOnly;
  adults: number;
  children: number;
  /** Units the reservation is allocated. */
  unitCount: number;
}

export interface ReconcileInput {
  external: ExternalReservation;
  /** Null when the booking has not been seen before. */
  local: LocalReservationSnapshot | null;
  /**
   * Units that are free on every night of the external booking's dates, with
   * the nights this reservation already holds counted as free.
   */
  freeUnits: number;
}

export type ReconcileReason =
  | 'new_booking'
  | 'in_step'
  | 'details_changed'
  | 'cancelled_on_channel'
  | 'cancelled_before_import'
  | 'already_released'
  | 'invalid_external'
  | 'no_free_unit'
  | 'new_nights_unavailable'
  | 'cancelled_locally'
  | 'cancelled_after_arrival'
  | 'changed_after_arrival'
  | 'changed_after_stay';

export interface ReconcileChanges {
  status?: 'confirmed';
  checkIn?: DateOnly;
  checkOut?: DateOnly;
  adults?: number;
  children?: number;
  unitCount?: number;
}

interface Explained {
  reason: ReconcileReason;
  /** One plain sentence, fit for `sync_events.message` and for the dashboard. */
  explanation: string;
}

export type ReconcileDecision =
  | (Explained & { action: 'create'; status: 'tentative' | 'confirmed' })
  | (Explained & {
      action: 'update';
      changes: ReconcileChanges;
      /** True when the dates or the number of units changed: allocations must be replaced. */
      reallocate: boolean;
    })
  | (Explained & { action: 'cancel' })
  | (Explained & { action: 'noop' })
  | (Explained & { action: 'conflict' });

function conflict(reason: ReconcileReason, explanation: string): ReconcileDecision {
  return { action: 'conflict', reason, explanation };
}

function noop(reason: ReconcileReason, explanation: string): ReconcileDecision {
  return { action: 'noop', reason, explanation };
}

function isCount(value: number, minimum: number): boolean {
  return Number.isInteger(value) && value >= minimum;
}

function invalidReason(external: ExternalReservation): string | null {
  if (external.externalReference.trim() === '') return 'it has no booking reference';
  if (!isValidRange({ startsOn: external.checkIn, endsOn: external.checkOut })) {
    return 'its dates are missing or the departure is not after the arrival';
  }
  if (!isCount(external.adults, 1)) return 'it does not say how many adults';
  if (!isCount(external.children, 0)) return 'its number of children is not a count';
  if (!isCount(external.unitCount, 1)) return 'it does not say how many units it takes';
  return null;
}

function differences(
  external: ExternalReservation,
  local: LocalReservationSnapshot,
): ReconcileChanges {
  const changes: ReconcileChanges = {};
  if (external.checkIn !== local.checkIn) changes.checkIn = external.checkIn;
  if (external.checkOut !== local.checkOut) changes.checkOut = external.checkOut;
  if (external.adults !== local.adults) changes.adults = external.adults;
  if (external.children !== local.children) changes.children = external.children;
  if (external.unitCount !== local.unitCount) changes.unitCount = external.unitCount;
  if (external.status === 'confirmed' && local.status === 'tentative') changes.status = 'confirmed';
  return changes;
}

function touchesNights(changes: ReconcileChanges): boolean {
  return (
    changes.checkIn !== undefined ||
    changes.checkOut !== undefined ||
    changes.unitCount !== undefined
  );
}

export function reconcileExternalReservation(input: ReconcileInput): ReconcileDecision {
  const { external, local, freeUnits } = input;

  const invalid = invalidReason(external);
  if (invalid) {
    return conflict(
      'invalid_external',
      `The channel's record cannot be used: ${invalid}. Nothing was changed.`,
    );
  }

  if (!local) {
    if (external.status === 'cancelled') {
      return noop(
        'cancelled_before_import',
        'The booking was already cancelled on the channel when it was first seen. Nothing to record.',
      );
    }
    if (freeUnits < external.unitCount) {
      return conflict(
        'no_free_unit',
        `The channel took a booking for ${external.checkIn} to ${external.checkOut} that needs ${external.unitCount} unit(s), but only ${freeUnits} are free here on those nights. The owner must decide what to do.`,
      );
    }
    return {
      action: 'create',
      status: external.status === 'confirmed' ? 'confirmed' : 'tentative',
      reason: 'new_booking',
      explanation: `New booking from the channel for ${external.checkIn} to ${external.checkOut}.`,
    };
  }

  if (external.status === 'cancelled') {
    if (local.status === 'cancelled' || local.status === 'no_show') {
      return noop(
        'already_released',
        'Cancelled on the channel; its nights are already free here.',
      );
    }
    if (local.status === 'checked_in' || local.status === 'checked_out') {
      return conflict(
        'cancelled_after_arrival',
        'The channel cancelled a booking whose guest has already arrived here. Nothing was changed.',
      );
    }
    return {
      action: 'cancel',
      reason: 'cancelled_on_channel',
      explanation: 'The booking was cancelled on the channel. Cancel it here and free its nights.',
    };
  }

  if (local.status === 'cancelled') {
    return conflict(
      'cancelled_locally',
      'The booking is cancelled here but still active on the channel. The owner must cancel it on the channel or reopen it here.',
    );
  }

  const changes = differences(external, local);
  if (Object.keys(changes).length === 0) {
    return noop('in_step', 'The booking here already matches the channel.');
  }

  if (local.status === 'checked_out' || local.status === 'no_show') {
    if (!touchesNights(changes)) {
      return noop('in_step', 'The stay is over; small differences on the channel are ignored.');
    }
    return conflict(
      'changed_after_stay',
      'The channel changed the dates or units of a stay that is already over here. Nothing was changed.',
    );
  }

  if (local.status === 'checked_in') {
    if (changes.checkIn !== undefined || changes.unitCount !== undefined) {
      return conflict(
        'changed_after_arrival',
        'The channel changed the arrival date or the number of units after the guest arrived. Nothing was changed.',
      );
    }
  }

  const needsNewNights =
    external.checkIn < local.checkIn ||
    external.checkOut > local.checkOut ||
    external.unitCount > local.unitCount;
  if (needsNewNights && freeUnits < external.unitCount) {
    return conflict(
      'new_nights_unavailable',
      `The channel changed the booking to ${external.checkIn} to ${external.checkOut} for ${external.unitCount} unit(s), but only ${freeUnits} are free here on those nights. The booking was left as it was.`,
    );
  }

  return {
    action: 'update',
    changes,
    reallocate: touchesNights(changes),
    reason: 'details_changed',
    explanation: 'The booking changed on the channel. Bring the local reservation in line with it.',
  };
}
