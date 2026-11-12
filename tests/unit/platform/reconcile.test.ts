import { describe, expect, it } from 'vitest';
import {
  reconcileExternalReservation,
  type LocalReservationSnapshot,
  type LocalReservationStatus,
  type ReconcileDecision,
} from '@/lib/channels/reconcile';
import type { ExternalReservation } from '@/lib/channels/types';

function external(overrides: Partial<ExternalReservation> = {}): ExternalReservation {
  return {
    channelCode: 'makemytrip',
    externalReference: 'NH7412589630',
    status: 'confirmed',
    checkIn: '2027-03-12',
    checkOut: '2027-03-15',
    adults: 2,
    children: 0,
    unitCount: 1,
    guest: { fullName: 'Test Guest', email: null, phone: null, country: 'IN' },
    externalListingId: 'L-1',
    externalRoomId: null,
    totalMinor: null,
    currency: null,
    updatedAt: null,
    raw: { anything: true },
    ...overrides,
  };
}

function local(overrides: Partial<LocalReservationSnapshot> = {}): LocalReservationSnapshot {
  return {
    id: '7d3b0c1e-1111-4222-8333-444455556666',
    status: 'confirmed',
    checkIn: '2027-03-12',
    checkOut: '2027-03-15',
    adults: 2,
    children: 0,
    unitCount: 1,
    ...overrides,
  };
}

function decide(
  externalOverrides: Partial<ExternalReservation>,
  localSnapshot: LocalReservationSnapshot | null,
  freeUnits = 5,
): ReconcileDecision {
  return reconcileExternalReservation({
    external: external(externalOverrides),
    local: localSnapshot,
    freeUnits,
  });
}

describe('reconcileExternalReservation: a booking not seen before', () => {
  it('creates it when units are free', () => {
    expect(decide({}, null, 1)).toMatchObject({
      action: 'create',
      status: 'confirmed',
      reason: 'new_booking',
    });
  });

  it('creates a pending booking as tentative', () => {
    expect(decide({ status: 'pending' }, null)).toMatchObject({
      action: 'create',
      status: 'tentative',
    });
  });

  it('is a conflict when the channel sold nights that are not free here', () => {
    expect(decide({}, null, 0)).toMatchObject({ action: 'conflict', reason: 'no_free_unit' });
    expect(decide({ unitCount: 3 }, null, 2)).toMatchObject({
      action: 'conflict',
      reason: 'no_free_unit',
    });
    expect(decide({ unitCount: 3 }, null, 3)).toMatchObject({ action: 'create' });
  });

  it('does nothing for a booking that was cancelled before it was ever imported', () => {
    expect(decide({ status: 'cancelled' }, null, 0)).toMatchObject({
      action: 'noop',
      reason: 'cancelled_before_import',
    });
  });
});

describe('reconcileExternalReservation: the channel cancelled', () => {
  const cases: [LocalReservationStatus, ReconcileDecision['action'], string][] = [
    ['tentative', 'cancel', 'cancelled_on_channel'],
    ['confirmed', 'cancel', 'cancelled_on_channel'],
    ['cancelled', 'noop', 'already_released'],
    ['no_show', 'noop', 'already_released'],
    ['checked_in', 'conflict', 'cancelled_after_arrival'],
    ['checked_out', 'conflict', 'cancelled_after_arrival'],
  ];
  it.each(cases)('local %s -> %s (%s)', (status, action, reason) => {
    expect(decide({ status: 'cancelled' }, local({ status }))).toMatchObject({ action, reason });
  });
});

describe('reconcileExternalReservation: the booking is active on the channel', () => {
  it('does nothing when both sides agree', () => {
    for (const status of ['confirmed', 'checked_in', 'checked_out', 'no_show'] as const) {
      expect(decide({}, local({ status }))).toMatchObject({ action: 'noop', reason: 'in_step' });
    }
  });

  it('is a conflict when the booking was cancelled here but not there', () => {
    expect(decide({}, local({ status: 'cancelled' }))).toMatchObject({
      action: 'conflict',
      reason: 'cancelled_locally',
    });
  });

  it('confirms a tentative reservation once the channel confirms it', () => {
    expect(decide({}, local({ status: 'tentative' }))).toEqual({
      action: 'update',
      changes: { status: 'confirmed' },
      reallocate: false,
      reason: 'details_changed',
      explanation: expect.any(String),
    });
    expect(decide({ status: 'pending' }, local({ status: 'tentative' }))).toMatchObject({
      action: 'noop',
    });
  });

  it('updates guest numbers without touching the nights', () => {
    expect(decide({ adults: 3, children: 1 }, local())).toMatchObject({
      action: 'update',
      changes: { adults: 3, children: 1 },
      reallocate: false,
    });
  });

  it('moves the dates when the new nights are free', () => {
    expect(decide({ checkIn: '2027-03-13', checkOut: '2027-03-17' }, local(), 1)).toMatchObject({
      action: 'update',
      changes: { checkIn: '2027-03-13', checkOut: '2027-03-17' },
      reallocate: true,
    });
  });

  it('is a conflict when the new nights are not free', () => {
    expect(decide({ checkOut: '2027-03-18' }, local(), 0)).toMatchObject({
      action: 'conflict',
      reason: 'new_nights_unavailable',
    });
    expect(decide({ checkIn: '2027-03-10' }, local(), 0)).toMatchObject({
      action: 'conflict',
      reason: 'new_nights_unavailable',
    });
    expect(decide({ unitCount: 2 }, local(), 1)).toMatchObject({
      action: 'conflict',
      reason: 'new_nights_unavailable',
    });
  });

  it('shortens a stay without asking for free units: it already holds those nights', () => {
    expect(decide({ checkIn: '2027-03-13', checkOut: '2027-03-14' }, local(), 0)).toMatchObject({
      action: 'update',
      changes: { checkIn: '2027-03-13', checkOut: '2027-03-14' },
      reallocate: true,
    });
    expect(decide({ unitCount: 1 }, local({ unitCount: 2 }), 0)).toMatchObject({
      action: 'update',
      changes: { unitCount: 1 },
      reallocate: true,
    });
  });

  it('after arrival: allows a later departure, refuses a changed arrival', () => {
    const inHouse = local({ status: 'checked_in' });
    expect(decide({ checkOut: '2027-03-16' }, inHouse, 1)).toMatchObject({
      action: 'update',
      changes: { checkOut: '2027-03-16' },
      reallocate: true,
    });
    expect(decide({ checkOut: '2027-03-16' }, inHouse, 0)).toMatchObject({
      action: 'conflict',
      reason: 'new_nights_unavailable',
    });
    expect(decide({ checkIn: '2027-03-11' }, inHouse)).toMatchObject({
      action: 'conflict',
      reason: 'changed_after_arrival',
    });
    expect(decide({ unitCount: 2 }, inHouse)).toMatchObject({
      action: 'conflict',
      reason: 'changed_after_arrival',
    });
    expect(decide({ adults: 4 }, inHouse)).toMatchObject({
      action: 'update',
      changes: { adults: 4 },
      reallocate: false,
    });
  });

  it('after the stay: ignores small differences, flags changed dates', () => {
    for (const status of ['checked_out', 'no_show'] as const) {
      expect(decide({ adults: 4 }, local({ status }))).toMatchObject({
        action: 'noop',
        reason: 'in_step',
      });
      expect(decide({ checkOut: '2027-03-16' }, local({ status }))).toMatchObject({
        action: 'conflict',
        reason: 'changed_after_stay',
      });
    }
  });
});

describe('reconcileExternalReservation: records that cannot be used', () => {
  it.each([
    ['no reference', { externalReference: '  ' }],
    ['departure on the arrival day', { checkOut: '2027-03-12' }],
    ['departure before arrival', { checkOut: '2027-03-10' }],
    ['a date that does not exist', { checkIn: '2027-02-30' }],
    ['no adults', { adults: 0 }],
    ['a fractional guest', { adults: 1.5 }],
    ['negative children', { children: -1 }],
    ['no units', { unitCount: 0 }],
  ] satisfies [string, Partial<ExternalReservation>][])(
    '%s is a conflict and changes nothing',
    (_label, overrides) => {
      for (const snapshot of [null, local()]) {
        expect(decide(overrides, snapshot)).toMatchObject({
          action: 'conflict',
          reason: 'invalid_external',
        });
      }
    },
  );
});

describe('reconcileExternalReservation: every decision explains itself', () => {
  it('gives a reason and a sentence', () => {
    const decisions = [
      decide({}, null),
      decide({}, null, 0),
      decide({ status: 'cancelled' }, local()),
      decide({}, local()),
      decide({ adults: 3 }, local()),
      decide({ adults: 0 }, local()),
    ];
    expect(new Set(decisions.map((decision) => decision.action))).toEqual(
      new Set(['create', 'conflict', 'cancel', 'noop', 'update']),
    );
    for (const decision of decisions) {
      expect(decision.reason).toMatch(/^[a-z_]+$/);
      expect(decision.explanation.length).toBeGreaterThan(20);
      expect(decision.explanation).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it('is pure: the same input gives the same decision and the input is not changed', () => {
    const input = { external: external({ adults: 3 }), local: local(), freeUnits: 2 };
    const copy = structuredClone(input);
    expect(reconcileExternalReservation(input)).toEqual(reconcileExternalReservation(input));
    expect(input).toEqual(copy);
  });
});
