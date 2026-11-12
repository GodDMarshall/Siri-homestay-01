import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBlock, createReservation, setUnitStatus } from '@/lib/booking';
import type { AvailabilityProvider, AvailabilityQuery } from '@/lib/channels/availability-provider';
import { availabilityProvider } from '@/lib/channels/availability-provider';
import { db } from '@/lib/db';
import { availabilityHint } from '@/lib/enquiry/availability-hint';
import {
  HINT_ADDRESS_BUCKET,
  HINT_ADDRESS_RULE,
  HINT_SITE_BUCKET,
  HINT_SITE_RULE,
} from '@/lib/enquiry/throttle';
import {
  closeDb,
  day,
  factsFor,
  hitsIn,
  resetEnquiryData,
  rowCounts,
  withDatabaseDown,
} from './helpers';

const SYSTEM = { kind: 'system', label: 'Enquiry tests' } as const;
const STAY = { checkIn: day(20), checkOut: day(23) };

beforeEach(resetEnquiryData);
afterAll(async () => {
  await resetEnquiryData();
  await closeDb();
});

async function switchHint(on: boolean): Promise<void> {
  await db()`update app.properties set public_availability = ${on} where slug = 'siri-homestay'`;
}

async function villa(number: number): Promise<string> {
  const rows = await db()<{ id: string }[]>`
    select id from app.units where code = ${`villa-${number}`}
  `;
  const id = rows[0]?.id;
  if (!id) throw new Error(`villa-${number} is not seeded`);
  return id;
}

async function reserve(unitIds: string[], checkIn: string, checkOut: string) {
  return createReservation(
    {
      guest: { fullName: 'Test Guest Hint', phone: '+91 00000 17320' },
      unitIds,
      checkIn,
      checkOut,
      adults: 2,
      channelCode: 'phone',
      status: 'confirmed',
    },
    SYSTEM,
  );
}

/** A provider that records what it is asked, and answers from the real one. */
function watchedProvider(): { provider: AvailabilityProvider; asked: AvailabilityQuery[] } {
  const asked: AvailabilityQuery[] = [];
  const real = availabilityProvider();
  return {
    asked,
    provider: {
      nightlyAvailability: (query) => {
        asked.push(query);
        return real.nightlyAvailability(query);
      },
      unitAvailability: (query) => {
        asked.push(query);
        return real.unitAvailability(query);
      },
    },
  };
}

describe('while the owner has not switched the hint on', () => {
  it('is off by default', async () => {
    const rows = await db()<{ on: boolean }[]>`
      select public_availability as "on" from app.properties where slug = 'siri-homestay'
    `;
    expect(rows).toEqual([{ on: false }]);
  });

  it('answers "off" and never looks at the allocations', async () => {
    // A stay that would change the answer, if anything were read.
    await reserve([await villa(1)], STAY.checkIn, STAY.checkOut);
    const { provider, asked } = watchedProvider();

    expect(await availabilityHint(STAY, factsFor(), { provider })).toEqual({ status: 'off' });
    expect(asked).toEqual([]);
  });

  it('counts nothing against the limits', async () => {
    for (let question = 0; question < 5; question += 1) {
      await availabilityHint(STAY, factsFor());
    }
    expect(await hitsIn(HINT_ADDRESS_BUCKET)).toBe(0);
    expect(await hitsIn(HINT_SITE_BUCKET)).toBe(0);
  });

  it('says nothing more for dates that are not a stay', async () => {
    expect(await availabilityHint({ checkIn: 'x', checkOut: 'y' }, factsFor())).toEqual({
      status: 'invalid',
    });
  });
});

describe('once the owner has switched it on', () => {
  beforeEach(() => switchHint(true));

  it('answers with the number of villas free for the whole stay, and nothing else', async () => {
    const { provider, asked } = watchedProvider();
    const hint = await availabilityHint(STAY, factsFor(), { provider });
    expect(hint).toEqual({ status: 'ok', freeVillas: 5 });
    expect(Object.keys(hint).sort()).toEqual(['freeVillas', 'status']);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.range).toEqual({ startsOn: STAY.checkIn, endsOn: STAY.checkOut });
  });

  it('reads real rows: reservations and blocks take villas away', async () => {
    await reserve([await villa(1), await villa(2)], day(21), day(22));
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 3 });

    await createBlock(
      { unitIds: [await villa(3)], startsOn: day(22), endsOn: day(30), reason: 'Painting' },
      SYSTEM,
    );
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 2 });
  });

  it('counts a villa only when it is free on every night, not on some', async () => {
    // Villa 1 is taken on the first night, villa 2 on the last: each night has
    // four villas free, but only three are free throughout.
    await reserve([await villa(1)], day(20), day(21));
    await reserve([await villa(2)], day(22), day(23));
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 3 });
  });

  it('lets one stay end on the day the next begins', async () => {
    await reserve([await villa(1)], day(17), day(20));
    await reserve([await villa(1)], day(23), day(25));
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 5 });
  });

  it('does not count a cancelled stay, and does not count a villa that is out of service', async () => {
    const reservation = await reserve([await villa(1)], STAY.checkIn, STAY.checkOut);
    await db()`
      update app.stay_allocations set is_active = false where reservation_id = ${reservation.id}
    `;
    await db()`
      update app.reservations
         set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'Test'
       where id = ${reservation.id}
    `;
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 5 });

    await setUnitStatus(await villa(5), { status: 'out_of_service' }, SYSTEM);
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 4 });
  });

  it('says zero when every villa is taken', async () => {
    const all = await Promise.all([1, 2, 3, 4, 5].map((number) => villa(number)));
    await reserve(all, day(19), day(24));
    expect(await availabilityHint(STAY, factsFor())).toEqual({ status: 'ok', freeVillas: 0 });
  });

  it('writes nothing but its own counters', async () => {
    await availabilityHint(STAY, factsFor());
    expect(await rowCounts()).toEqual({
      enquiries: 0,
      guests: 0,
      outbox: 0,
      audit: 0,
      allocations: 0,
      rateLimitHits: 2,
    });
  });

  it.each([
    ['dates that are not dates', { checkIn: '14/02/2027', checkOut: 'soon' }],
    ['missing dates', { checkIn: null, checkOut: undefined }],
    ['a check-out on the day of check-in', { checkIn: day(20), checkOut: day(20) }],
    ['a check-out before check-in', { checkIn: day(20), checkOut: day(19) }],
    ['a check-in in the past', { checkIn: day(-1), checkOut: day(2) }],
    ['a check-in beyond the booking window', { checkIn: day(366), checkOut: day(367) }],
    ['a stay longer than an enquiry may ask for', { checkIn: day(10), checkOut: day(41) }],
  ])('answers nothing about %s', async (_what, stay) => {
    const { provider, asked } = watchedProvider();
    expect(await availabilityHint(stay, factsFor(), { provider })).toEqual({ status: 'invalid' });
    expect(asked).toEqual([]);
  });

  it('answers thirty questions in ten minutes from one address, then asks for patience', async () => {
    expect(HINT_ADDRESS_RULE).toEqual({ limit: 30, windowSeconds: 600 });
    expect(HINT_SITE_RULE).toEqual({ limit: 600, windowSeconds: 600 });
    // One minute into the current ten-minute window: every question lands in it.
    const now = new Date(Math.floor(Date.now() / 600_000) * 600_000 + 60_000);
    for (let question = 0; question < HINT_ADDRESS_RULE.limit; question += 1) {
      const hint = await availabilityHint(STAY, factsFor(), { now });
      expect(hint.status).toBe('ok');
    }
    const { provider, asked } = watchedProvider();
    expect(await availabilityHint(STAY, factsFor(), { now, provider })).toEqual({
      status: 'limited',
      retryAfterSeconds: 9 * 60,
    });
    expect(asked).toEqual([]);

    // Somebody else is still answered.
    expect((await availabilityHint(STAY, factsFor('203.0.113.50'), { now })).status).toBe('ok');
  });

  it('says so when the database does not answer', async () => {
    const { result, logged } = await withDatabaseDown(() => availabilityHint(STAY, factsFor()));
    expect(result).toEqual({ status: 'unavailable' });
    expect(logged.join('\n')).toContain('Availability hint:');
  });
});
