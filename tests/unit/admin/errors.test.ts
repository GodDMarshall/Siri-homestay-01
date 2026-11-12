import { describe, expect, it } from 'vitest';
import { describeBookingError, describeHolder, inDashboardWords } from '@/lib/admin/errors';
import {
  ConflictError,
  InvalidTransitionError,
  NotFoundError,
  UnitUnavailableError,
  ValidationError,
} from '@/lib/booking/errors';
import type { AllocationHolder } from '@/lib/booking/types';

const villa3 = { id: 'u3', code: 'villa-3', name: 'Villa 3' };

const heldByBooking: AllocationHolder = {
  allocationId: 'a1',
  kind: 'reservation',
  unit: villa3,
  startsOn: '2027-03-02',
  endsOn: '2027-03-05',
  reservation: {
    id: 'r1',
    reference: 'SR-4M8T2X',
    status: 'checked_in',
    guestName: 'Test Guest One',
  },
  reason: null,
  externalReference: null,
};

const heldByBlock: AllocationHolder = {
  allocationId: 'a2',
  kind: 'block',
  unit: { id: 'u5', code: 'villa-5', name: 'Villa 5' },
  startsOn: '2027-06-10',
  endsOn: '2027-06-14',
  reservation: null,
  reason: 'Roof repairs',
  externalReference: null,
};

describe('describeBookingError', () => {
  it('validation: a general message, and each message under its field', () => {
    const described = describeBookingError(
      new ValidationError({
        checkOut: ['Choose a day after the arrival.'],
        'guest.phone': ['Enter a phone number.'],
      }),
    );
    expect(described.code).toBe('validation');
    expect(described.message).toBe(
      'Nothing was saved yet. Please check the details marked below and try again.',
    );
    expect(described.fieldErrors).toEqual({
      checkOut: ['Choose a day after the arrival.'],
      'guest.phone': ['Enter a phone number.'],
    });
  });

  it('validation about the form as a whole puts that sentence first', () => {
    const described = describeBookingError(
      new ValidationError({}, ['Give a guest or choose one.', 'And another thing.']),
    );
    expect(described.message).toBe('Give a guest or choose one.');
    expect(described.details).toEqual(['And another thing.']);
  });

  it('not found: names the record in the dashboard words and says what to do', () => {
    expect(describeBookingError(new NotFoundError('reservation', 'x')).message).toBe(
      'That booking could not be found. It may have been removed, or this page is out of date. Go back to the list and open it again.',
    );
    expect(describeBookingError(new NotFoundError('unit', 'x')).message).toMatch(/^That villa /);
    expect(describeBookingError(new NotFoundError('rate plan', 'x')).message).toMatch(
      /^That rate /,
    );
    expect(describeBookingError(new NotFoundError('enquiry', 'x')).code).toBe('not_found');
  });

  it('villa taken: says nothing was saved, and lists everything in the way with fixed status words', () => {
    const described = describeBookingError(
      new UnitUnavailableError({
        reason: 'taken',
        unit: villa3,
        requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
        conflicts: [heldByBooking, heldByBlock],
      }),
    );
    expect(described.code).toBe('unit_unavailable');
    expect(described.message).toBe(
      'Villa 3 is not free for Mon 1 Mar to Thu 4 Mar 2027. Nothing was saved. Choose another villa or change the dates.',
    );
    expect(described.details).toEqual([
      'Villa 3: booking SR-4M8T2X for Test Guest One (Checked in), Tue 2 Mar to Fri 5 Mar 2027.',
      'Villa 5: blocked Thu 10 Jun to Mon 14 Jun 2027 (Roof repairs).',
    ]);
    expect(described.message).not.toMatch(/reservation|checked_in/i);
  });

  it('villa out of service: says where to put it back in service', () => {
    const described = describeBookingError(
      new UnitUnavailableError({
        reason: 'out_of_service',
        unit: villa3,
        requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
      }),
    );
    expect(described.message).toMatch(/^Villa 3 is out of service/);
    expect(described.message).toMatch(/Nothing was saved/);
    expect(described.message).toMatch(/Villas page/);
    expect(described.details).toEqual([]);
  });

  it('a villa that could not be identified is still described', () => {
    const described = describeBookingError(
      new UnitUnavailableError({
        reason: 'taken',
        unit: null,
        requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
      }),
    );
    expect(described.message).toMatch(/^One of the villas chosen is not free/);
  });

  it('status move not allowed: the fixed status words, what may follow, and that nothing changed', () => {
    const described = describeBookingError(
      new InvalidTransitionError({
        entity: 'reservation',
        from: 'checked_in',
        to: 'no_show',
        allowed: ['checked_out'],
      }),
    );
    expect(described.code).toBe('invalid_transition');
    expect(described.message).toBe(
      'This booking is now "Checked in", so it cannot be changed to "No-show". From "Checked in" it can only become "Checked out". Nothing was changed: someone may have updated it since this page was opened.',
    );

    const enquiry = describeBookingError(
      new InvalidTransitionError({
        entity: 'enquiry',
        from: 'new',
        to: 'converted',
        allowed: ['contacted', 'declined', 'spam', 'closed'],
      }),
    );
    expect(enquiry.message).toContain(
      'This enquiry is now "New", so it cannot be changed to "Booked".',
    );
    expect(enquiry.message).toContain('"Contacted", "Declined", "Spam" or "Closed"');

    const final = describeBookingError(
      new InvalidTransitionError({
        entity: 'reservation',
        from: 'checked_out',
        to: 'confirmed',
        allowed: [],
      }),
    );
    expect(final.message).toContain('Nothing can follow "Checked out".');
  });

  it('status move with a sentence from the booking core keeps that sentence, in dashboard words', () => {
    const described = describeBookingError(
      new InvalidTransitionError({
        entity: 'reservation',
        from: 'confirmed',
        to: 'tentative',
        allowed: [],
        message:
          'Only a cancelled reservation can be reopened. Reservation SR-4M8T2X is confirmed.',
      }),
    );
    expect(described.message).toBe(
      'Only a cancelled booking can be reopened. Booking SR-4M8T2X is confirmed. Nothing was changed.',
    );
  });

  it('conflict: keeps the code for the page, and lists what a villa still holds', () => {
    const described = describeBookingError(
      new ConflictError(
        'unit_has_future_allocations',
        'Villa 3 still holds 2 stays or blocks from today on. Move or cancel them first.',
        { unit: villa3, heldAllocations: [heldByBooking, heldByBlock] },
      ),
    );
    expect(described.code).toBe('unit_has_future_allocations');
    expect(described.message).toMatch(/^Villa 3 still holds 2 stays or blocks/);
    expect(described.details).toHaveLength(2);

    const notEditable = describeBookingError(
      new ConflictError(
        'reservation_not_editable',
        'Reservation SR-4M8T2X is checked out, so its dates can no longer be changed.',
      ),
    );
    expect(notEditable.message).toBe(
      'Booking SR-4M8T2X is checked out, so its dates can no longer be changed.',
    );
    expect(notEditable.details).toEqual([]);
  });

  it('ignores conflict details that are not holders', () => {
    const described = describeBookingError(
      new ConflictError('stay_not_started', 'This stay starts on 1 Mar 2027.', {
        heldAllocations: ['nonsense', null, { unit: {} }],
      }),
    );
    expect(described.details).toEqual([]);
  });
});

describe('wording helpers', () => {
  it('describes an external hold without inventing a name', () => {
    expect(
      describeHolder({
        ...heldByBlock,
        kind: 'external_hold',
        reason: null,
        externalReference: 'X1',
      }),
    ).toBe('Villa 5: held by another calendar, Thu 10 Jun to Mon 14 Jun 2027.');
  });

  it('replaces the booking core words for records, and only whole words', () => {
    expect(inDashboardWords('Reservation SR-1 and two reservations.')).toBe(
      'Booking SR-1 and two bookings.',
    );
    expect(inDashboardWords('The rate plan of this room type.')).toBe(
      'The rate of this villa type.',
    );
    expect(inDashboardWords('Preservation is fine.')).toBe('Preservation is fine.');
  });
});
