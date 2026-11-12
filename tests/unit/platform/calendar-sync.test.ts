import { describe, expect, it } from 'vitest';
import {
  allocationsToCalendarEvents,
  calendarEventsToHolds,
  holdReference,
  parseHoldReference,
  planHoldSync,
  type AllocationForCalendar,
  type HoldDraft,
} from '@/lib/channels/calendar-sync';
import { parseCalendar, serializeCalendar, type IcalEvent } from '@/lib/channels/ical';
import {
  addDays,
  daysBetween,
  formatLongDate,
  formatShortDate,
  fromCompactDate,
  isDateOnly,
  isValidRange,
  toCompactDate,
} from '@/lib/channels/date-only';

const UNIT = '11111111-1111-4111-8111-111111111111';
const LISTING = '22222222-2222-4222-8222-222222222222';
const OTHER_LISTING = '33333333-3333-4333-8333-333333333333';
const TODAY = '2027-03-10';

function allocation(overrides: Partial<AllocationForCalendar> = {}): AllocationForCalendar {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    unitId: UNIT,
    kind: 'reservation',
    startsOn: '2027-03-12',
    endsOn: '2027-03-15',
    externalReference: null,
    ...overrides,
  };
}

function remoteEvent(overrides: Partial<IcalEvent> = {}): IcalEvent {
  return {
    uid: 'evt-1@channel.example',
    startsOn: '2027-03-20',
    endsOn: '2027-03-22',
    summary: 'Reserved',
    description: null,
    status: null,
    ...overrides,
  };
}

describe('date-only helpers', () => {
  it('accepts real calendar dates only', () => {
    expect(isDateOnly('2027-03-01')).toBe(true);
    expect(isDateOnly('2028-02-29')).toBe(true);
    expect(isDateOnly('2027-02-29')).toBe(false);
    expect(isDateOnly('2027-13-01')).toBe(false);
    expect(isDateOnly('2027-3-1')).toBe(false);
    expect(isDateOnly('2027-03-01T00:00:00Z')).toBe(false);
    expect(isDateOnly(20270301)).toBe(false);
    expect(isDateOnly(null)).toBe(false);
  });

  it('adds days and counts nights across months, years and leap days', () => {
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2027-03-01', '2027-03-04')).toBe(3);
    expect(daysBetween('2027-12-30', '2028-01-02')).toBe(3);
    expect(daysBetween('2027-03-04', '2027-03-01')).toBe(-3);
    expect(() => addDays('yesterday', 1)).toThrow(/calendar date/);
  });

  it('accepts a range only when it ends after it starts', () => {
    expect(isValidRange({ startsOn: '2027-03-01', endsOn: '2027-03-02' })).toBe(true);
    expect(isValidRange({ startsOn: '2027-03-01', endsOn: '2027-03-01' })).toBe(false);
    expect(isValidRange({ startsOn: '2027-03-02', endsOn: '2027-03-01' })).toBe(false);
    expect(isValidRange({ startsOn: 'x', endsOn: '2027-03-01' })).toBe(false);
    expect(isValidRange({ startsOn: '2027-02-30', endsOn: '2027-03-02' })).toBe(false);
  });

  it('converts to and from the iCalendar form and formats dates for people', () => {
    expect(toCompactDate('2027-03-01')).toBe('20270301');
    expect(fromCompactDate('20270301')).toBe('2027-03-01');
    expect(fromCompactDate('20270230')).toBeNull();
    expect(fromCompactDate('2027-03-01')).toBeNull();
    expect(formatLongDate('2027-03-12')).toBe('Friday, 12 March 2027');
    expect(formatLongDate('2028-02-29')).toBe('Tuesday, 29 February 2028');
    expect(formatShortDate('2027-03-02')).toBe('2 Mar 2027');
  });
});

describe('hold references', () => {
  it('carry the channel, the listing and the remote UID, and read back', () => {
    const reference = holdReference('airbnb', LISTING, 'evt:with:colons@channel.example');
    expect(reference).toBe(`airbnb:${LISTING}:evt:with:colons@channel.example`);
    expect(parseHoldReference(reference)).toEqual({
      channelCode: 'airbnb',
      listingId: LISTING,
      uid: 'evt:with:colons@channel.example',
    });
  });

  it.each([null, '', 'just-a-uid', 'airbnb:only-two', ':x:y', 'airbnb::uid', 'airbnb:listing:'])(
    'reads %j as not a hold reference',
    (value) => {
      expect(parseHoldReference(value)).toBeNull();
    },
  );
});

describe('allocationsToCalendarEvents (outbound)', () => {
  const options = { uidDomain: 'sirihomestay.in', today: TODAY };

  it('maps each allocation to one all-day event with the same exclusive end', () => {
    const events = allocationsToCalendarEvents([allocation()], options);
    expect(events).toEqual([
      {
        uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa@sirihomestay.in',
        startsOn: '2027-03-12',
        endsOn: '2027-03-15',
        summary: 'Not available',
        description: null,
        status: 'CONFIRMED',
      },
    ]);
  });

  it('never puts a guest or a reason into the feed', () => {
    const events = allocationsToCalendarEvents(
      [
        allocation({ kind: 'block' }),
        allocation({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          startsOn: '2027-04-01',
          endsOn: '2027-04-02',
        }),
      ],
      { ...options, summary: 'Booked' },
    );
    for (const item of events) {
      expect(item.summary).toBe('Booked');
      expect(item.description).toBeNull();
    }
  });

  it('leaves out stays that are over, keeps one that ends tomorrow, and sorts by date', () => {
    const events = allocationsToCalendarEvents(
      [
        allocation({ id: 'c', startsOn: '2027-05-01', endsOn: '2027-05-03' }),
        allocation({ id: 'past', startsOn: '2027-03-01', endsOn: '2027-03-05' }),
        allocation({ id: 'ends-today', startsOn: '2027-03-08', endsOn: '2027-03-10' }),
        allocation({ id: 'in-house', startsOn: '2027-03-09', endsOn: '2027-03-11' }),
        allocation({ id: 'a', startsOn: '2027-04-01', endsOn: '2027-04-02' }),
      ],
      options,
    );
    expect(events.map((item) => item.uid)).toEqual([
      'in-house@sirihomestay.in',
      'a@sirihomestay.in',
      'c@sirihomestay.in',
    ]);
  });

  it('does not send a channel its own bookings back', () => {
    const fromThisListing = allocation({
      id: 'own',
      kind: 'external_hold',
      externalReference: holdReference('airbnb', LISTING, 'x@channel.example'),
    });
    const fromAnother = allocation({
      id: 'other',
      kind: 'external_hold',
      startsOn: '2027-04-01',
      endsOn: '2027-04-03',
      externalReference: holdReference('makemytrip', OTHER_LISTING, 'y'),
    });
    const uids = (forListingId?: string) =>
      allocationsToCalendarEvents([fromThisListing, fromAnother], { ...options, forListingId }).map(
        (item) => item.uid,
      );
    expect(uids(LISTING)).toEqual(['other@sirihomestay.in']);
    expect(uids(OTHER_LISTING)).toEqual(['own@sirihomestay.in']);
    expect(uids()).toEqual(['own@sirihomestay.in', 'other@sirihomestay.in']);
  });

  it('produces events the serialiser accepts and the parser reads back', () => {
    const events = allocationsToCalendarEvents(
      [
        allocation(),
        allocation({ id: 'b', kind: 'block', startsOn: '2027-04-01', endsOn: '2027-04-08' }),
      ],
      options,
    );
    const text = serializeCalendar(
      { prodId: '-//Siri Homestay//Availability//EN', name: 'Villa 1', events },
      { dtstamp: new Date('2027-03-10T00:00:00Z') },
    );
    expect(parseCalendar(text).events).toEqual(events);
  });
});

describe('calendarEventsToHolds (inbound)', () => {
  const options = {
    channelCode: 'airbnb' as const,
    listingId: LISTING,
    unitId: UNIT,
    today: TODAY,
  };

  it('turns a remote event into an external hold for the unit, same dates', () => {
    expect(calendarEventsToHolds([remoteEvent()], options)).toEqual([
      {
        unitId: UNIT,
        startsOn: '2027-03-20',
        endsOn: '2027-03-22',
        externalReference: `airbnb:${LISTING}:evt-1@channel.example`,
      },
    ]);
  });

  it('ignores cancelled, past, empty and malformed events', () => {
    const holds = calendarEventsToHolds(
      [
        remoteEvent({ uid: 'cancelled', status: 'CANCELLED' }),
        remoteEvent({ uid: 'over', startsOn: '2027-03-01', endsOn: '2027-03-05' }),
        remoteEvent({ uid: 'ended-today', startsOn: '2027-03-08', endsOn: '2027-03-10' }),
        remoteEvent({ uid: 'no-nights', startsOn: '2027-03-20', endsOn: '2027-03-20' }),
        remoteEvent({ uid: 'bad-date', startsOn: '2027-02-30', endsOn: '2027-03-22' }),
        remoteEvent({ uid: 'in-progress', startsOn: '2027-03-09', endsOn: '2027-03-11' }),
      ],
      options,
    );
    expect(holds.map((hold) => hold.externalReference)).toEqual([`airbnb:${LISTING}:in-progress`]);
  });

  it('ignores our own events coming back from the channel', () => {
    const holds = calendarEventsToHolds(
      [remoteEvent({ uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa@sirihomestay.in' }), remoteEvent()],
      { ...options, ownUidDomain: 'sirihomestay.in' },
    );
    expect(holds).toHaveLength(1);
    expect(holds[0]?.externalReference).toContain('evt-1@channel.example');
  });

  it('keeps the last of two events with one UID and sorts by start', () => {
    const holds = calendarEventsToHolds(
      [
        remoteEvent({ uid: 'later', startsOn: '2027-06-01', endsOn: '2027-06-03' }),
        remoteEvent({ uid: 'dup', startsOn: '2027-04-01', endsOn: '2027-04-02' }),
        remoteEvent({ uid: 'dup', startsOn: '2027-04-05', endsOn: '2027-04-09' }),
      ],
      options,
    );
    expect(
      holds.map((hold) => [hold.externalReference.split(':')[2], hold.startsOn, hold.endsOn]),
    ).toEqual([
      ['dup', '2027-04-05', '2027-04-09'],
      ['later', '2027-06-01', '2027-06-03'],
    ]);
  });
});

describe('planHoldSync', () => {
  const reference = (uid: string) => holdReference('airbnb', LISTING, uid);
  const hold = (uid: string, startsOn: string, endsOn: string): AllocationForCalendar =>
    allocation({
      id: `alloc-${uid}`,
      kind: 'external_hold',
      startsOn,
      endsOn,
      externalReference: reference(uid),
    });
  const draft = (uid: string, startsOn: string, endsOn: string): HoldDraft => ({
    unitId: UNIT,
    startsOn,
    endsOn,
    externalReference: reference(uid),
  });

  it('creates, changes, releases and leaves alone', () => {
    const plan = planHoldSync(
      [
        hold('same', '2027-04-01', '2027-04-03'),
        hold('moved', '2027-04-10', '2027-04-12'),
        hold('gone', '2027-05-01', '2027-05-02'),
      ],
      [
        draft('same', '2027-04-01', '2027-04-03'),
        draft('moved', '2027-04-11', '2027-04-14'),
        draft('new', '2027-06-01', '2027-06-04'),
      ],
    );
    expect(plan.unchanged.map((item) => item.id)).toEqual(['alloc-same']);
    expect(plan.change).toEqual([
      {
        allocationId: 'alloc-moved',
        from: { startsOn: '2027-04-10', endsOn: '2027-04-12' },
        to: draft('moved', '2027-04-11', '2027-04-14'),
      },
    ]);
    expect(plan.release.map((item) => item.id)).toEqual(['alloc-gone']);
    expect(plan.create).toEqual([draft('new', '2027-06-01', '2027-06-04')]);
  });

  it('does nothing when the feed and the holds agree, and releases everything for an empty feed', () => {
    const existing = [hold('a', '2027-04-01', '2027-04-03'), hold('b', '2027-04-05', '2027-04-06')];
    const same = planHoldSync(existing, [
      draft('a', '2027-04-01', '2027-04-03'),
      draft('b', '2027-04-05', '2027-04-06'),
    ]);
    expect(same).toMatchObject({ create: [], change: [], release: [] });
    expect(same.unchanged).toHaveLength(2);

    const empty = planHoldSync(existing, []);
    expect(empty.release).toHaveLength(2);
    expect(empty).toMatchObject({ create: [], change: [], unchanged: [] });
  });

  it('releases a duplicate hold and a hold without a reference', () => {
    const plan = planHoldSync(
      [
        hold('a', '2027-04-01', '2027-04-03'),
        { ...hold('a', '2027-04-01', '2027-04-03'), id: 'duplicate' },
        allocation({ id: 'orphan', kind: 'external_hold' }),
      ],
      [draft('a', '2027-04-01', '2027-04-03')],
    );
    expect(plan.unchanged.map((item) => item.id)).toEqual(['alloc-a']);
    expect(plan.release.map((item) => item.id)).toEqual(['duplicate', 'orphan']);
    expect(plan.create).toEqual([]);
  });
});
