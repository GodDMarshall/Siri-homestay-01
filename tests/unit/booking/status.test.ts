import { describe, expect, it } from 'vitest';
import {
  canConvertEnquiry,
  canTransitionEnquiry,
  canTransitionReservation,
  CONVERTIBLE_ENQUIRY_STATUSES,
  EDITABLE_RESERVATION_STATUSES,
  ENQUIRY_TRANSITIONS,
  HOLDING_RESERVATION_STATUSES,
  INITIAL_RESERVATION_STATUSES,
  isReservationEditable,
  REOPEN_RESERVATION_STATUSES,
  RESERVATION_TRANSITIONS,
  reservationHoldsNights,
} from '@/lib/booking/status';
import {
  ENQUIRY_STATUSES,
  RESERVATION_STATUSES,
  type EnquiryStatus,
  type ReservationStatus,
} from '@/lib/booking/types';

/** Every status reachable from `start` by following the table. */
function reachable<S extends string>(table: Readonly<Record<S, readonly S[]>>, start: S): Set<S> {
  const seen = new Set<S>();
  const queue: S[] = [start];
  while (queue.length > 0) {
    const current = queue.shift() as S;
    for (const next of table[current]) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

describe('reservation transitions', () => {
  // docs/ARCHITECTURE.md, "Booking rules":
  //   tentative → confirmed → checked_in → checked_out;
  //   tentative|confirmed → cancelled; confirmed → no_show.
  const CONTRACT: [ReservationStatus, ReservationStatus][] = [
    ['tentative', 'confirmed'],
    ['confirmed', 'checked_in'],
    ['checked_in', 'checked_out'],
    ['tentative', 'cancelled'],
    ['confirmed', 'cancelled'],
    ['confirmed', 'no_show'],
  ];

  it('has a row for every status of the database type, in its order', () => {
    expect(Object.keys(RESERVATION_TRANSITIONS)).toEqual([...RESERVATION_STATUSES]);
    expect(RESERVATION_STATUSES).toEqual([
      'tentative',
      'confirmed',
      'checked_in',
      'checked_out',
      'cancelled',
      'no_show',
    ]);
  });

  it('allows exactly the six moves of the contract', () => {
    const allowed: string[] = [];
    for (const from of RESERVATION_STATUSES) {
      for (const to of RESERVATION_STATUSES) {
        if (canTransitionReservation(from, to)) allowed.push(`${from}>${to}`);
      }
    }
    expect(allowed.sort()).toEqual(CONTRACT.map(([from, to]) => `${from}>${to}`).sort());
  });

  it.each(CONTRACT)('allows %s → %s', (from, to) => {
    expect(canTransitionReservation(from, to)).toBe(true);
  });

  it('never allows a status to follow itself', () => {
    for (const status of RESERVATION_STATUSES) {
      expect(canTransitionReservation(status, status)).toBe(false);
    }
  });

  it('lets nothing leave checked_out, cancelled or no_show', () => {
    expect(RESERVATION_TRANSITIONS.checked_out).toEqual([]);
    expect(RESERVATION_TRANSITIONS.cancelled).toEqual([]);
    expect(RESERVATION_TRANSITIONS.no_show).toEqual([]);
  });

  it('never moves backwards', () => {
    const backwards: [ReservationStatus, ReservationStatus][] = [
      ['confirmed', 'tentative'],
      ['checked_in', 'confirmed'],
      ['checked_in', 'tentative'],
      ['checked_out', 'checked_in'],
      ['cancelled', 'tentative'],
      ['cancelled', 'confirmed'],
      ['no_show', 'confirmed'],
    ];
    for (const [from, to] of backwards) {
      expect(canTransitionReservation(from, to), `${from} → ${to}`).toBe(false);
    }
  });

  it('does not skip steps or cancel a stay that has begun', () => {
    expect(canTransitionReservation('tentative', 'checked_in')).toBe(false);
    expect(canTransitionReservation('tentative', 'checked_out')).toBe(false);
    expect(canTransitionReservation('tentative', 'no_show')).toBe(false);
    expect(canTransitionReservation('confirmed', 'checked_out')).toBe(false);
    expect(canTransitionReservation('checked_in', 'cancelled')).toBe(false);
    expect(canTransitionReservation('checked_in', 'no_show')).toBe(false);
    expect(canTransitionReservation('checked_out', 'cancelled')).toBe(false);
  });

  it('can reach every status from tentative, and every path ends', () => {
    expect(reachable(RESERVATION_TRANSITIONS, 'tentative')).toEqual(
      new Set(['confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show']),
    );
    // No status leads back to itself: the table has no cycles.
    for (const status of RESERVATION_STATUSES) {
      expect(reachable(RESERVATION_TRANSITIONS, status).has(status), status).toBe(false);
    }
  });

  it('knows which statuses hold nights', () => {
    expect(HOLDING_RESERVATION_STATUSES).toEqual([
      'tentative',
      'confirmed',
      'checked_in',
      'checked_out',
    ]);
    expect(RESERVATION_STATUSES.filter((status) => !reservationHoldsNights(status))).toEqual([
      'cancelled',
      'no_show',
    ]);
  });

  it('releases nights only on a move into cancelled or no_show', () => {
    for (const from of RESERVATION_STATUSES) {
      for (const to of RESERVATION_TRANSITIONS[from]) {
        // Every allowed move starts from a status that holds nights.
        expect(reservationHoldsNights(from), `${from} → ${to}`).toBe(true);
        expect(reservationHoldsNights(to)).toBe(to !== 'cancelled' && to !== 'no_show');
      }
    }
  });

  it('knows which statuses can be edited, started in and reopened into', () => {
    expect(EDITABLE_RESERVATION_STATUSES).toEqual(['tentative', 'confirmed', 'checked_in']);
    expect(RESERVATION_STATUSES.filter(isReservationEditable)).toEqual([
      'tentative',
      'confirmed',
      'checked_in',
    ]);
    expect(INITIAL_RESERVATION_STATUSES).toEqual(['tentative', 'confirmed']);
    expect(REOPEN_RESERVATION_STATUSES).toEqual(['tentative', 'confirmed']);
    // Reopening is deliberately not in the table: it has to win the nights again.
    for (const to of REOPEN_RESERVATION_STATUSES) {
      expect(canTransitionReservation('cancelled', to)).toBe(false);
    }
  });
});

describe('enquiry transitions', () => {
  const ALLOWED: [EnquiryStatus, EnquiryStatus][] = [
    ['new', 'contacted'],
    ['new', 'declined'],
    ['new', 'spam'],
    ['new', 'closed'],
    ['contacted', 'declined'],
    ['contacted', 'spam'],
    ['contacted', 'closed'],
    ['declined', 'contacted'],
    ['declined', 'closed'],
    ['spam', 'new'],
    ['closed', 'contacted'],
  ];

  it('has a row for every status of the database type, in its order', () => {
    expect(Object.keys(ENQUIRY_TRANSITIONS).sort()).toEqual([...ENQUIRY_STATUSES].sort());
    expect(ENQUIRY_STATUSES).toEqual([
      'new',
      'contacted',
      'converted',
      'declined',
      'spam',
      'closed',
    ]);
  });

  it('allows exactly the listed moves', () => {
    const allowed: string[] = [];
    for (const from of ENQUIRY_STATUSES) {
      for (const to of ENQUIRY_STATUSES) {
        if (canTransitionEnquiry(from, to)) allowed.push(`${from}>${to}`);
      }
    }
    expect(allowed.sort()).toEqual(ALLOWED.map(([from, to]) => `${from}>${to}`).sort());
  });

  it('never sets converted by hand and never leaves it', () => {
    for (const status of ENQUIRY_STATUSES) {
      expect(canTransitionEnquiry(status, 'converted'), status).toBe(false);
      expect(canTransitionEnquiry('converted', status), status).toBe(false);
    }
    expect(ENQUIRY_TRANSITIONS.converted).toEqual([]);
  });

  it('converts only from new or contacted', () => {
    expect(CONVERTIBLE_ENQUIRY_STATUSES).toEqual(['new', 'contacted']);
    expect(ENQUIRY_STATUSES.filter(canConvertEnquiry)).toEqual(['new', 'contacted']);
  });

  it('lets a mistake be undone: spam, declined and closed are not dead ends', () => {
    expect(canTransitionEnquiry('spam', 'new')).toBe(true);
    expect(canTransitionEnquiry('declined', 'contacted')).toBe(true);
    expect(canTransitionEnquiry('closed', 'contacted')).toBe(true);
    // From any of them an enquiry can get back to a status that can be converted.
    for (const status of ['spam', 'declined', 'closed'] as const) {
      const within = reachable(ENQUIRY_TRANSITIONS, status);
      expect(
        CONVERTIBLE_ENQUIRY_STATUSES.some((convertible) => within.has(convertible)),
        status,
      ).toBe(true);
    }
  });

  it('never allows a status to follow itself', () => {
    for (const status of ENQUIRY_STATUSES) {
      expect(canTransitionEnquiry(status, status)).toBe(false);
    }
  });
});
