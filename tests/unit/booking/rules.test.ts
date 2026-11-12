import { describe, expect, it } from 'vitest';
import {
  checkBlockDates,
  checkEnquiryStay,
  checkReservationDates,
  latestEnquiryCheckIn,
  MAX_BLOCK_NIGHTS,
  MAX_RESERVATION_NIGHTS,
  MAX_UNITS_PER_REQUEST,
  type EnquiryLimits,
  type EnquiryStay,
} from '@/lib/booking/rules';
import { addDays } from '@/lib/dates';

const TODAY = '2026-11-12';
const LIMITS: EnquiryLimits = {
  minNights: 1,
  maxNights: 30,
  bookingWindowDays: 365,
  maxGuestsPerEnquiry: 40,
};
const CONTEXT = { today: TODAY, requestableUnits: 5 };

function stay(overrides: Partial<EnquiryStay> = {}): EnquiryStay {
  return {
    checkIn: '2026-12-24',
    checkOut: '2026-12-27',
    adults: 2,
    children: 0,
    unitsRequested: 1,
    ...overrides,
  };
}

describe('checkEnquiryStay', () => {
  it('accepts an ordinary stay', () => {
    expect(checkEnquiryStay(stay(), LIMITS, CONTEXT)).toEqual({});
  });

  it('accepts a check-in today and refuses one yesterday', () => {
    expect(
      checkEnquiryStay(stay({ checkIn: TODAY, checkOut: '2026-11-13' }), LIMITS, CONTEXT),
    ).toEqual({});
    expect(
      checkEnquiryStay(stay({ checkIn: '2026-11-11', checkOut: '2026-11-13' }), LIMITS, CONTEXT),
    ).toEqual({ checkIn: ['Check-in cannot be in the past. Choose today or a later date.'] });
  });

  it('accepts a check-in on the last day of the booking window and refuses the day after', () => {
    const last = latestEnquiryCheckIn(TODAY, LIMITS);
    expect(last).toBe('2027-11-12');
    expect(
      checkEnquiryStay(stay({ checkIn: last, checkOut: addDays(last, 2) }), LIMITS, CONTEXT),
    ).toEqual({});
    const after = addDays(last, 1);
    expect(
      checkEnquiryStay(stay({ checkIn: after, checkOut: addDays(after, 2) }), LIMITS, CONTEXT),
    ).toEqual({
      checkIn: [
        'We take enquiries up to 365 days ahead. Choose a check-in on or before 12 Nov 2027.',
      ],
    });
  });

  it('counts the window across a leap day', () => {
    // 2028 is a leap year: 365 days after 1 January 2028 is 31 December 2028.
    expect(latestEnquiryCheckIn('2028-01-01', LIMITS)).toBe('2028-12-31');
    expect(latestEnquiryCheckIn('2027-01-01', LIMITS)).toBe('2028-01-01');
  });

  it('needs check-out after check-in', () => {
    const message = { checkOut: ['Check-out must be after check-in.'] };
    expect(
      checkEnquiryStay(stay({ checkIn: '2026-12-24', checkOut: '2026-12-24' }), LIMITS, CONTEXT),
    ).toEqual(message);
    expect(
      checkEnquiryStay(stay({ checkIn: '2026-12-24', checkOut: '2026-12-20' }), LIMITS, CONTEXT),
    ).toEqual(message);
  });

  it('enforces the shortest and the longest stay, both inclusive', () => {
    const limits = { ...LIMITS, minNights: 2, maxNights: 7 };
    const nights = (count: number) =>
      checkEnquiryStay(
        stay({ checkIn: '2026-12-24', checkOut: addDays('2026-12-24', count) }),
        limits,
        CONTEXT,
      );
    expect(nights(1)).toEqual({
      checkOut: ['The shortest stay is 2 nights. Choose a later check-out.'],
    });
    expect(nights(2)).toEqual({});
    expect(nights(7)).toEqual({});
    expect(nights(8).checkOut?.[0]).toContain('7 nights');
    expect(
      checkEnquiryStay(
        stay({ checkOut: '2026-12-25' }),
        { ...LIMITS, minNights: 1, maxNights: 1 },
        CONTEXT,
      ),
    ).toEqual({});
  });

  it('counts nights across month and year ends', () => {
    const limits = { ...LIMITS, maxNights: 3 };
    expect(
      checkEnquiryStay(stay({ checkIn: '2026-12-30', checkOut: '2027-01-02' }), limits, CONTEXT),
    ).toEqual({});
    expect(
      checkEnquiryStay(stay({ checkIn: '2026-12-30', checkOut: '2027-01-03' }), limits, CONTEXT),
    ).toHaveProperty('checkOut');
    expect(
      checkEnquiryStay(stay({ checkIn: '2027-02-27', checkOut: '2027-03-02' }), limits, CONTEXT),
    ).toEqual({});
  });

  it('counts adults and children together against the guest limit', () => {
    expect(checkEnquiryStay(stay({ adults: 30, children: 10 }), LIMITS, CONTEXT)).toEqual({});
    expect(checkEnquiryStay(stay({ adults: 30, children: 11 }), LIMITS, CONTEXT)).toEqual({
      adults: ['One enquiry can cover up to 40 guests. For a larger group, please phone us.'],
    });
  });

  it('allows between one unit and the units in service', () => {
    expect(checkEnquiryStay(stay({ unitsRequested: 5 }), LIMITS, CONTEXT)).toEqual({});
    expect(checkEnquiryStay(stay({ unitsRequested: 6 }), LIMITS, CONTEXT)).toEqual({
      unitsRequested: ['You can ask for up to 5 villas in one enquiry.'],
    });
    expect(
      checkEnquiryStay(stay({ unitsRequested: 2 }), LIMITS, { today: TODAY, requestableUnits: 1 }),
    ).toEqual({ unitsRequested: ['You can ask for 1 villa in one enquiry.'] });
    expect(
      checkEnquiryStay(stay({ unitsRequested: 1 }), LIMITS, { today: TODAY, requestableUnits: 0 }),
    ).toEqual({
      unitsRequested: ['This form cannot take an enquiry at the moment. Please phone us instead.'],
    });
  });

  it('never lets one enquiry ask for more than the database can store', () => {
    expect(MAX_UNITS_PER_REQUEST).toBe(20);
    const many = { today: TODAY, requestableUnits: 50 };
    expect(checkEnquiryStay(stay({ unitsRequested: 20 }), LIMITS, many)).toEqual({});
    expect(checkEnquiryStay(stay({ unitsRequested: 21 }), LIMITS, many)).toEqual({
      unitsRequested: ['You can ask for up to 20 villas in one enquiry.'],
    });
  });

  it('reports every broken rule at once, one message per field', () => {
    const errors = checkEnquiryStay(
      {
        checkIn: '2026-11-01',
        checkOut: '2026-10-30',
        adults: 50,
        children: 0,
        unitsRequested: 9,
      },
      LIMITS,
      CONTEXT,
    );
    expect(Object.keys(errors).sort()).toEqual(['adults', 'checkIn', 'checkOut', 'unitsRequested']);
    for (const messages of Object.values(errors)) expect(messages).toHaveLength(1);
  });

  it('says nothing about availability', () => {
    const everyMessage = [
      ...Object.values(checkEnquiryStay(stay({ checkIn: '2020-01-01' }), LIMITS, CONTEXT)),
      ...Object.values(checkEnquiryStay(stay({ unitsRequested: 9 }), LIMITS, CONTEXT)),
      ...Object.values(checkEnquiryStay(stay({ adults: 99 }), LIMITS, CONTEXT)),
    ]
      .flat()
      .join(' ')
      .toLowerCase();
    expect(everyMessage).not.toMatch(/available|free|full|booked|sold/);
  });
});

describe('checkReservationDates', () => {
  it('accepts past, present and future stays', () => {
    expect(checkReservationDates({ checkIn: '2026-11-10', checkOut: '2026-11-12' }, TODAY)).toEqual(
      {},
    );
    expect(checkReservationDates({ checkIn: TODAY, checkOut: '2026-11-13' }, TODAY)).toEqual({});
    expect(checkReservationDates({ checkIn: '2028-02-28', checkOut: '2028-03-01' }, TODAY)).toEqual(
      {},
    );
  });

  it('needs at least one night and at most a year', () => {
    expect(checkReservationDates({ checkIn: TODAY, checkOut: TODAY }, TODAY)).toEqual({
      checkOut: ['Check-out must be after check-in.'],
    });
    expect(
      checkReservationDates(
        { checkIn: TODAY, checkOut: addDays(TODAY, MAX_RESERVATION_NIGHTS) },
        TODAY,
      ),
    ).toEqual({});
    expect(
      checkReservationDates(
        { checkIn: TODAY, checkOut: addDays(TODAY, MAX_RESERVATION_NIGHTS + 1) },
        TODAY,
      ),
    ).toEqual({ checkOut: ['A stay can be at most 365 nights. Check the dates.'] });
  });

  it('catches a mistyped year', () => {
    expect(checkReservationDates({ checkIn: '1999-12-31', checkOut: '2000-01-02' }, TODAY)).toEqual(
      { checkIn: ['That check-in date is too far in the past. Check the year.'] },
    );
    expect(checkReservationDates({ checkIn: '2000-01-01', checkOut: '2000-01-02' }, TODAY)).toEqual(
      {},
    );
    expect(checkReservationDates({ checkIn: '2207-03-01', checkOut: '2207-03-03' }, TODAY)).toEqual(
      { checkIn: ['That check-in date is more than three years away. Check the year.'] },
    );
    expect(
      checkReservationDates(
        { checkIn: addDays(TODAY, 1095), checkOut: addDays(TODAY, 1096) },
        TODAY,
      ),
    ).toEqual({});
  });
});

describe('checkBlockDates', () => {
  it('accepts a block of one night up to the longest allowed', () => {
    expect(checkBlockDates({ startsOn: '2026-12-01', endsOn: '2026-12-02' })).toEqual({});
    expect(
      checkBlockDates({ startsOn: '2026-12-01', endsOn: addDays('2026-12-01', MAX_BLOCK_NIGHTS) }),
    ).toEqual({});
    expect(
      checkBlockDates({
        startsOn: '2026-12-01',
        endsOn: addDays('2026-12-01', MAX_BLOCK_NIGHTS + 1),
      }),
    ).toHaveProperty('endsOn');
  });

  it('refuses an empty or reversed range and a mistyped year', () => {
    expect(checkBlockDates({ startsOn: '2026-12-02', endsOn: '2026-12-02' })).toEqual({
      endsOn: ['The block must end after it starts.'],
    });
    expect(checkBlockDates({ startsOn: '2026-12-05', endsOn: '2026-12-02' })).toHaveProperty(
      'endsOn',
    );
    expect(checkBlockDates({ startsOn: '1926-12-01', endsOn: '1926-12-02' })).toHaveProperty(
      'startsOn',
    );
  });
});
