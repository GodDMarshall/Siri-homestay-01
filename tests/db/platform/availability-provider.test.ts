import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import {
  LocalInventoryProvider,
  MAX_AVAILABILITY_NIGHTS,
  availabilityProvider,
  unitsFreeThroughout,
  type AvailabilityProvider,
} from '@/lib/channels/availability-provider';
import { addDays } from '@/lib/channels/date-only';
import { closeDb, resetData } from './helpers';

// A room type of its own with four units, so the counts below do not depend on
// what any other test does to the five seeded villas.
//   test-a  active          block 1-3 June, external hold 5-6 June
//   test-b  active          reservation 2-5 June
//   test-c  active          nothing active in the first week of June
//   test-d  out of service  nothing at all
const WEEK = { startsOn: '2027-06-01', endsOn: '2027-06-08' };

let propertyId = '';
let roomTypeId = '';
let reservationId = '';
const unit: Record<'a' | 'b' | 'c' | 'd', string> = { a: '', b: '', c: '', d: '' };

async function insertAllocation(values: {
  unitId: string;
  kind: 'reservation' | 'block' | 'external_hold';
  startsOn: string;
  endsOn: string;
  reservationId?: string;
  isActive?: boolean;
  externalReference?: string;
}): Promise<string> {
  const rows = await db()<{ id: string }[]>`
    insert into app.stay_allocations
      (unit_id, kind, reservation_id, starts_on, ends_on, reason, external_reference, is_active)
    values (
      ${values.unitId},
      ${values.kind},
      ${values.reservationId ?? null},
      ${values.startsOn},
      ${values.endsOn},
      ${values.kind === 'block' ? 'Test block' : null},
      ${values.externalReference ?? null},
      ${values.isActive ?? true}
    )
    returning id
  `;
  const id = rows[0]?.id;
  if (!id) throw new Error('Allocation was not inserted.');
  return id;
}

async function seedAllocations(): Promise<void> {
  const [guest] = await db()<{ id: string }[]>`
    insert into app.guests (full_name, phone, phone_normalised)
    values ('Test Guest', '+91 90000 00000', '+919000000000')
    returning id
  `;
  const [reservation] = await db()<{ id: string }[]>`
    insert into app.reservations
      (reference, property_id, guest_id, status, check_in, check_out, adults, source_channel_id)
    select 'SR-TEST01', ${propertyId}::uuid, ${guest?.id ?? null}::uuid, 'confirmed', '2027-06-02',
           '2027-06-05', 2, c.id
      from app.channels c
     where c.code = 'phone'
    returning id
  `;
  reservationId = reservation?.id ?? '';

  await insertAllocation({
    unitId: unit.a,
    kind: 'block',
    startsOn: '2027-06-01',
    endsOn: '2027-06-03',
  });
  await insertAllocation({
    unitId: unit.a,
    kind: 'external_hold',
    startsOn: '2027-06-05',
    endsOn: '2027-06-06',
    externalReference: 'airbnb:listing:evt-1',
  });
  await insertAllocation({
    unitId: unit.b,
    kind: 'reservation',
    reservationId,
    startsOn: '2027-06-02',
    endsOn: '2027-06-05',
  });
  // Around test-c: a released block over the whole week, a stay that ends on
  // the first day and one that starts on the day after the last night.
  await insertAllocation({
    unitId: unit.c,
    kind: 'block',
    startsOn: '2027-06-01',
    endsOn: '2027-06-08',
    isActive: false,
  });
  await insertAllocation({
    unitId: unit.c,
    kind: 'block',
    startsOn: '2027-05-28',
    endsOn: '2027-06-01',
  });
  await insertAllocation({
    unitId: unit.c,
    kind: 'block',
    startsOn: '2027-06-08',
    endsOn: '2027-06-10',
  });
}

beforeAll(async () => {
  await resetData();
  const sql = db();
  const [property] = await sql<
    { id: string }[]
  >`select id from app.properties where slug = 'siri-homestay'`;
  if (!property) throw new Error('Base data is missing.');
  propertyId = property.id;
  const [roomType] = await sql<{ id: string }[]>`
    insert into app.room_types (property_id, code, name, is_published, sort_order)
    values (${propertyId}, 'test-availability', 'Test type', false, 99)
    returning id
  `;
  roomTypeId = roomType?.id ?? '';
  const units = await sql<{ id: string; code: string }[]>`
    insert into app.units ${sql(
      (['a', 'b', 'c', 'd'] as const).map((letter, index) => ({
        property_id: propertyId,
        room_type_id: roomTypeId,
        code: `test-${letter}`,
        name: `Test ${letter.toUpperCase()}`,
        status: letter === 'd' ? 'out_of_service' : 'active',
        sort_order: 100 + index,
      })),
    )}
    returning id, code
  `;
  for (const row of units) unit[row.code.slice(-1) as 'a' | 'b' | 'c' | 'd'] = row.id;
});

beforeEach(async () => {
  await resetData();
  await seedAllocations();
});

afterAll(async () => {
  await resetData();
  await db()`delete from app.units where room_type_id = ${roomTypeId}`;
  await db()`delete from app.room_types where id = ${roomTypeId}`;
  await closeDb();
});

describe('LocalInventoryProvider', () => {
  const provider: AvailabilityProvider = new LocalInventoryProvider();

  it('counts free units for every night of the range', async () => {
    const nights = await provider.nightlyAvailability({ range: WEEK, roomTypeId });
    expect(nights).toEqual([
      { date: '2027-06-01', sellableUnits: 3, freeUnits: 2 }, // test-a blocked
      { date: '2027-06-02', sellableUnits: 3, freeUnits: 1 }, // test-a blocked, test-b reserved
      { date: '2027-06-03', sellableUnits: 3, freeUnits: 2 }, // the block ended on the 3rd
      { date: '2027-06-04', sellableUnits: 3, freeUnits: 2 },
      { date: '2027-06-05', sellableUnits: 3, freeUnits: 2 }, // test-b left, test-a held externally
      { date: '2027-06-06', sellableUnits: 3, freeUnits: 3 },
      { date: '2027-06-07', sellableUnits: 3, freeUnits: 3 },
    ]);
  });

  it('never counts an out-of-service unit as free, and returns dates as text', async () => {
    const nights = await provider.nightlyAvailability({
      range: { startsOn: '2027-09-01', endsOn: '2027-09-03' },
      roomTypeId,
    });
    expect(nights).toEqual([
      { date: '2027-09-01', sellableUnits: 3, freeUnits: 3 },
      { date: '2027-09-02', sellableUnits: 3, freeUnits: 3 },
    ]);
  });

  it('says for each unit whether it is free for the whole range, and what holds it', async () => {
    const units = await provider.unitAvailability({ range: WEEK, roomTypeId });
    expect(units.map((item) => [item.code, item.status, item.free])).toEqual([
      ['test-a', 'active', false],
      ['test-b', 'active', false],
      ['test-c', 'active', true],
      ['test-d', 'out_of_service', false],
    ]);
    expect(units[0]).toMatchObject({ unitId: unit.a, name: 'Test A', roomTypeId });
    expect(units[0]?.holds).toEqual([
      {
        allocationId: expect.any(String),
        kind: 'block',
        reservationId: null,
        startsOn: '2027-06-01',
        endsOn: '2027-06-03',
      },
      {
        allocationId: expect.any(String),
        kind: 'external_hold',
        reservationId: null,
        startsOn: '2027-06-05',
        endsOn: '2027-06-06',
      },
    ]);
    expect(units[1]?.holds).toEqual([
      {
        allocationId: expect.any(String),
        kind: 'reservation',
        reservationId,
        startsOn: '2027-06-02',
        endsOn: '2027-06-05',
      },
    ]);
    // Released rows and back-to-back stays do not hold the range.
    expect(units[2]?.holds).toEqual([]);
    expect(units[3]?.holds).toEqual([]);
    expect(unitsFreeThroughout(units)).toBe(1);
  });

  it('can count the nights a reservation already holds as free, for that reservation only', async () => {
    const units = await provider.unitAvailability({ range: WEEK, roomTypeId });
    // test-b is held by the reservation itself; test-a is held by a block and a hold.
    expect(unitsFreeThroughout(units, { ignoreReservationId: reservationId })).toBe(2);
    expect(
      unitsFreeThroughout(units, { ignoreReservationId: '00000000-0000-4000-8000-000000000000' }),
    ).toBe(1);
    // An out-of-service unit stays out, whoever asks.
    await db()`update app.units set status = 'out_of_service' where id = ${unit.b}`;
    try {
      const after = await provider.unitAvailability({ range: WEEK, roomTypeId });
      expect(unitsFreeThroughout(after, { ignoreReservationId: reservationId })).toBe(1);
    } finally {
      await db()`update app.units set status = 'active' where id = ${unit.b}`;
    }
  });

  it('treats the end of a stay as free: back-to-back ranges do not collide', async () => {
    // 3 to 5 June sits between test-a's block (ends the 3rd) and its hold (starts the 5th).
    const between = await provider.unitAvailability({
      range: { startsOn: '2027-06-03', endsOn: '2027-06-05' },
      roomTypeId,
    });
    expect(between.map((item) => [item.code, item.free])).toEqual([
      ['test-a', true],
      ['test-b', false],
      ['test-c', true],
      ['test-d', false],
    ]);
    expect(unitsFreeThroughout(between)).toBe(2);

    const weekend = await provider.unitAvailability({
      range: { startsOn: '2027-06-06', endsOn: '2027-06-08' },
      roomTypeId,
    });
    expect(unitsFreeThroughout(weekend)).toBe(3);

    // One night earlier and test-c's earlier stay is in the way.
    const earlier = await provider.unitAvailability({
      range: { startsOn: '2027-05-31', endsOn: '2027-06-02' },
      roomTypeId,
    });
    expect(earlier.find((item) => item.code === 'test-c')).toMatchObject({
      free: false,
      holds: [{ startsOn: '2027-05-28', endsOn: '2027-06-01' }],
    });
  });

  it('the lowest nightly count can be higher than the units free throughout', async () => {
    const range = { startsOn: '2027-06-03', endsOn: '2027-06-06' };
    const nights = await provider.nightlyAvailability({ range, roomTypeId });
    const units = await provider.unitAvailability({ range, roomTypeId });
    // Two units are free on each of the three nights, but not the same two:
    // only test-c is free on all of them.
    expect(nights.map((night) => night.freeUnits)).toEqual([2, 2, 2]);
    expect(unitsFreeThroughout(units)).toBe(1);
    expect(units.filter((item) => item.free).map((item) => item.code)).toEqual(['test-c']);
  });

  it('a unit put out of service stops counting, though its allocation stays', async () => {
    await db()`update app.units set status = 'out_of_service' where id = ${unit.b}`;
    try {
      const nights = await provider.nightlyAvailability({
        range: { startsOn: '2027-06-06', endsOn: '2027-06-07' },
        roomTypeId,
      });
      expect(nights).toEqual([{ date: '2027-06-06', sellableUnits: 2, freeUnits: 2 }]);
      const units = await provider.unitAvailability({ range: WEEK, roomTypeId });
      expect(units.find((item) => item.code === 'test-b')).toMatchObject({
        status: 'out_of_service',
        free: false,
        holds: [{ kind: 'reservation' }],
      });
    } finally {
      await db()`update app.units set status = 'active' where id = ${unit.b}`;
    }
  });

  it('without a filter it covers every unit; with a property it covers that property', async () => {
    const all = await provider.unitAvailability({ range: WEEK });
    const codes = all.map((item) => item.code);
    for (const code of ['test-a', 'test-b', 'test-c', 'test-d']) expect(codes).toContain(code);
    // The seeded villas are there too, in display order ahead of the test units.
    expect(codes.indexOf('villa-1')).toBeGreaterThanOrEqual(0);
    expect(codes.indexOf('villa-1')).toBeLessThan(codes.indexOf('test-a'));

    const sameProperty = await provider.nightlyAvailability({ range: WEEK, propertyId });
    const everything = await provider.nightlyAvailability({ range: WEEK });
    expect(sameProperty).toEqual(everything);
    expect(everything[0]?.sellableUnits).toBeGreaterThanOrEqual(3);

    const nowhere = await provider.nightlyAvailability({
      range: WEEK,
      propertyId: '00000000-0000-4000-8000-000000000000',
    });
    expect(nowhere.every((night) => night.sellableUnits === 0 && night.freeUnits === 0)).toBe(true);
    expect(nowhere).toHaveLength(7);
  });

  it('reads inside a transaction when given one', async () => {
    await db()
      .begin(async (tx) => {
        await tx`
          insert into app.stay_allocations (unit_id, kind, starts_on, ends_on, reason)
          values (${unit.c}, 'block', '2027-06-06', '2027-06-07', 'not committed')
        `;
        const inside = await new LocalInventoryProvider(tx).unitAvailability({
          range: WEEK,
          roomTypeId,
        });
        expect(unitsFreeThroughout(inside)).toBe(0);
        // The pool does not see it yet.
        expect(
          unitsFreeThroughout(await provider.unitAvailability({ range: WEEK, roomTypeId })),
        ).toBe(1);
        throw new Error('roll back');
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== 'roll back') throw error;
      });
    expect(unitsFreeThroughout(await provider.unitAvailability({ range: WEEK, roomTypeId }))).toBe(
      1,
    );
  });

  it('refuses ranges and ids that make no sense, before touching the database', async () => {
    const bad = [
      { range: { startsOn: '2027-06-08', endsOn: '2027-06-01' } },
      { range: { startsOn: '2027-06-01', endsOn: '2027-06-01' } },
      { range: { startsOn: '2027-02-30', endsOn: '2027-03-02' } },
      { range: { startsOn: '01/06/2027', endsOn: '08/06/2027' } },
      { range: { startsOn: "2027-06-01'; drop table app.units; --", endsOn: '2027-06-08' } },
      {
        range: {
          startsOn: '2027-06-01',
          endsOn: addDays('2027-06-01', MAX_AVAILABILITY_NIGHTS + 1),
        },
      },
      { range: WEEK, roomTypeId: 'villa' },
      { range: WEEK, propertyId: 'siri-homestay' },
    ];
    for (const query of bad) {
      await expect(provider.nightlyAvailability(query)).rejects.toThrow(/Availability:/);
      await expect(provider.unitAvailability(query)).rejects.toThrow(/Availability:/);
    }
    const longest = {
      range: { startsOn: '2027-06-01', endsOn: addDays('2027-06-01', MAX_AVAILABILITY_NIGHTS) },
      roomTypeId,
    };
    expect(await provider.nightlyAvailability(longest)).toHaveLength(MAX_AVAILABILITY_NIGHTS);
  });

  it('is what availabilityProvider() hands out', async () => {
    const shared = availabilityProvider();
    expect(shared).toBeInstanceOf(LocalInventoryProvider);
    expect(availabilityProvider()).toBe(shared);
    expect(unitsFreeThroughout(await shared.unitAvailability({ range: WEEK, roomTypeId }))).toBe(1);
  });
});
