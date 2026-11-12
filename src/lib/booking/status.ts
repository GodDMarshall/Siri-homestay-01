// Which status may follow which. The database stores any status; these tables
// are the rule (docs/ARCHITECTURE.md, "Booking rules"), and the services refuse
// every move that is not listed here.
//
// Pure: safe to import anywhere (the dashboard uses it to decide which buttons
// to show).

import type { EnquiryStatus, ReservationStatus } from './types';

/**
 * Moves `setReservationStatus` accepts.
 *
 *   tentative → confirmed → checked_in → checked_out
 *   tentative | confirmed → cancelled
 *   confirmed → no_show
 *
 * Nothing leaves checked_out, cancelled or no_show. The one way back is
 * `reopenCancelledReservation`, which is not a row of this table because it
 * has to win the nights again.
 */
export const RESERVATION_TRANSITIONS: Readonly<
  Record<ReservationStatus, readonly ReservationStatus[]>
> = {
  tentative: ['confirmed', 'cancelled'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['checked_out'],
  checked_out: [],
  cancelled: [],
  no_show: [],
};

/** Statuses in which a reservation holds its nights (its allocations are active). */
export const HOLDING_RESERVATION_STATUSES: readonly ReservationStatus[] = [
  'tentative',
  'confirmed',
  'checked_in',
  'checked_out',
];

/** Statuses in which dates, units and guest numbers can still be changed. */
export const EDITABLE_RESERVATION_STATUSES: readonly ReservationStatus[] = [
  'tentative',
  'confirmed',
  'checked_in',
];

/** Statuses a cancelled reservation can be reopened into. */
export const REOPEN_RESERVATION_STATUSES = ['tentative', 'confirmed'] as const;
export type ReopenReservationStatus = (typeof REOPEN_RESERVATION_STATUSES)[number];

/** Statuses a new reservation can start in. */
export const INITIAL_RESERVATION_STATUSES = ['tentative', 'confirmed'] as const;
export type InitialReservationStatus = (typeof INITIAL_RESERVATION_STATUSES)[number];

export function canTransitionReservation(from: ReservationStatus, to: ReservationStatus): boolean {
  return RESERVATION_TRANSITIONS[from].includes(to);
}

export function reservationHoldsNights(status: ReservationStatus): boolean {
  return HOLDING_RESERVATION_STATUSES.includes(status);
}

export function isReservationEditable(status: ReservationStatus): boolean {
  return EDITABLE_RESERVATION_STATUSES.includes(status);
}

/**
 * Moves `setEnquiryStatus` accepts. `converted` is absent on purpose: an
 * enquiry becomes converted only through `convertEnquiryToReservation`, and a
 * converted enquiry stays converted (its reservation carries on from there).
 *
 *   new       → contacted, declined, spam, closed
 *   contacted → declined, spam, closed
 *   declined  → contacted (the guest came back), closed
 *   spam      → new (it was not spam after all)
 *   closed    → contacted (reopened)
 */
export const ENQUIRY_TRANSITIONS: Readonly<Record<EnquiryStatus, readonly EnquiryStatus[]>> = {
  new: ['contacted', 'declined', 'spam', 'closed'],
  contacted: ['declined', 'spam', 'closed'],
  converted: [],
  declined: ['contacted', 'closed'],
  spam: ['new'],
  closed: ['contacted'],
};

/** Statuses from which an enquiry can be converted into a reservation. */
export const CONVERTIBLE_ENQUIRY_STATUSES: readonly EnquiryStatus[] = ['new', 'contacted'];

export function canTransitionEnquiry(from: EnquiryStatus, to: EnquiryStatus): boolean {
  return ENQUIRY_TRANSITIONS[from].includes(to);
}

export function canConvertEnquiry(status: EnquiryStatus): boolean {
  return CONVERTIBLE_ENQUIRY_STATUSES.includes(status);
}
