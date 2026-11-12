import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelReservation,
  countFreeUnitsPerNight,
  createBlock,
  createReservation,
  createRoomType,
  createUnit,
  findFirstConflict,
  findFreeUnits,
  findHolders,
  getCalendar,
  getUnitAvailability,
  listRoomTypes,
  setUnitStatus,
  ValidationError,
  type CreateReservationInput,
  type ReservationDetail,
} from '@/lib/booking';
import { closeDb, day, resetBookingData, SYSTEM, testGuest, villaIds } from './helpers';

let villas: Record<string, string>;

function villa(code: string): string {
  const id = villas[code];
  if (!id) throw new Error(`No unit ${code} in the base data.`);
  return id;
}

function stay(
  unitCodes: string[],
  from: number,
  to: number,
  guest = 1,
  extra: Partial<CreateReservationInput> = {},
): CreateReservationInput {
  return {
    guest: testGuest(guest),
    unitIds: unitCodes.map(villa),
    checkIn: day(from),
    checkOut: day(to),
    adults: 2,
    channelCode: 'phone',
    status: 'confirmed',
    ...extra,
  };
}

/**
 * The picture used by most tests (days relative to today):
 *
 *            10  11  12  13  14  15
 *   villa-1  [A   A   A]  .  [B   B]      A confirmed, B tentative (back to back + gap)
 *   villa-2   .  [block  ]  .   .   .     "Repainting", days 11 and 12
 *   villa-3   .   .   .   .   .   .       free
 *   villa-4  [C   C]  .   .   .   .       C cancelled: holds nothing
 *   villa-5   out of service, holds D on day 12
 */
async function picture() {
  const a = await createReservation(stay(['villa-1'], 10, 13, 1), SYSTEM);
  const b = await createReservation(stay(['villa-1'], 14, 16, 2, { status: 'tentative' }), SYSTEM);
  const [block] = await createBlock(
    { unitIds: [villa('villa-2')], startsOn: day(11), endsOn: day(13), reason: 'Repainting' },
    SYSTEM,
  );
  const c = await createReservation(stay(['villa-4'], 10, 12, 3), SYSTEM);
  await cancelReservation(c.id, { reason: 'Changed plans' }, SYSTEM);
  const d = await createReservation(stay(['villa-5'], 12, 13, 4), SYSTEM);
  await setUnitStatus(
    villa('villa-5'),
    { status: 'out_of_service', allowExistingAllocations: true },
    SYSTEM,
  );
  if (!block) throw new Error('The block was not created.');
  return { a, b, c, d, block };
}

beforeAll(async () => {
  await resetBookingData();
  villas = await villaIds();
});
beforeEach(resetBookingData);
afterAll(async () => {
  await resetBookingData();
  await closeDb();
});

describe('countFreeUnitsPerNight', () => {
  it('reports an empty calendar as fully free', async () => {
    const nights = await countFreeUnitsPerNight({ startsOn: day(0), endsOn: day(3) });
    expect(nights).toEqual([
      { date: day(0), sellableUnits: 5, takenUnits: 0, freeUnits: 5 },
      { date: day(1), sellableUnits: 5, takenUnits: 0, freeUnits: 5 },
      { date: day(2), sellableUnits: 5, takenUnits: 0, freeUnits: 5 },
    ]);
  });

  it('counts reservations, blocks and out-of-service units night by night', async () => {
    await picture();
    const nights = await countFreeUnitsPerNight({ startsOn: day(9), endsOn: day(17) });
    expect(nights.map((night) => night.date)).toEqual([
      day(9),
      day(10),
      day(11),
      day(12),
      day(13),
      day(14),
      day(15),
      day(16),
    ]);
    // Four villas are in service. Free = in service and not held.
    expect(nights.map((night) => night.sellableUnits)).toEqual([4, 4, 4, 4, 4, 4, 4, 4]);
    //                                              day:  9  10  11  12  13  14  15  16
    expect(nights.map((night) => night.takenUnits)).toEqual([0, 1, 2, 3, 0, 1, 1, 0]);
    expect(nights.map((night) => night.freeUnits)).toEqual([4, 3, 2, 2, 4, 3, 3, 4]);
  });

  it('treats the check-out day as free', async () => {
    await createReservation(stay(['villa-3'], 5, 7), SYSTEM);
    const nights = await countFreeUnitsPerNight({ startsOn: day(4), endsOn: day(8) });
    expect(nights.map((night) => night.freeUnits)).toEqual([5, 4, 4, 5]);
  });

  it('can look at one room type only', async () => {
    const cottage = await createRoomType({ code: 'test-cottage', name: 'Test cottage' }, SYSTEM);
    const unit = await createUnit(
      { roomTypeId: cottage.id, code: 'test-cottage-1', name: 'Test cottage 1' },
      SYSTEM,
    );
    await createReservation({ ...stay([], 5, 6), unitIds: [unit.id, villa('villa-1')] }, SYSTEM);

    const [villaType] = (await listRoomTypes()).filter((type) => type.code === 'villa');
    const all = await countFreeUnitsPerNight({ startsOn: day(5), endsOn: day(6) });
    const villasOnly = await countFreeUnitsPerNight(
      { startsOn: day(5), endsOn: day(6) },
      { roomTypeId: villaType?.id },
    );
    const cottages = await countFreeUnitsPerNight(
      { startsOn: day(5), endsOn: day(6) },
      { roomTypeId: cottage.id },
    );
    expect(all).toEqual([{ date: day(5), sellableUnits: 6, takenUnits: 2, freeUnits: 4 }]);
    expect(villasOnly).toEqual([{ date: day(5), sellableUnits: 5, takenUnits: 1, freeUnits: 4 }]);
    expect(cottages).toEqual([{ date: day(5), sellableUnits: 1, takenUnits: 1, freeUnits: 0 }]);
  });

  it('handles a whole year in one query and refuses an unreasonable range', async () => {
    await picture();
    const year = await countFreeUnitsPerNight({ startsOn: day(0), endsOn: day(365) });
    expect(year).toHaveLength(365);
    expect(year.filter((night) => night.takenUnits > 0)).toHaveLength(5);

    await expect(
      countFreeUnitsPerNight({ startsOn: day(0), endsOn: day(401) }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      countFreeUnitsPerNight({ startsOn: day(3), endsOn: day(3) }),
    ).rejects.toMatchObject({
      fieldErrors: { endsOn: ['The end date must be after the start date.'] },
    });
    await expect(
      countFreeUnitsPerNight({ startsOn: 'today', endsOn: day(3) }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('findFreeUnits', () => {
  it('returns units in service that nothing holds on any night of the range', async () => {
    await picture();
    const codes = async (from: number, to: number) =>
      (await findFreeUnits({ startsOn: day(from), endsOn: day(to) })).map((unit) => unit.code);

    expect(await codes(10, 13)).toEqual(['villa-3', 'villa-4']);
    expect(await codes(13, 14)).toEqual(['villa-1', 'villa-2', 'villa-3', 'villa-4']);
    // Back to back with A (leaves day 13) and B (arrives day 14): the gap night is free.
    expect(await codes(13, 15)).toEqual(['villa-2', 'villa-3', 'villa-4']);
    expect(await codes(9, 11)).toEqual(['villa-2', 'villa-3', 'villa-4']);
    expect(await codes(0, 5)).toEqual(['villa-1', 'villa-2', 'villa-3', 'villa-4']);
    const free = await findFreeUnits({ startsOn: day(10), endsOn: day(13) });
    expect(free[0]).toMatchObject({ code: 'villa-3', status: 'active', roomTypeCode: 'villa' });
  });

  it('agrees with what can actually be booked', async () => {
    await picture();
    const range = { startsOn: day(10), endsOn: day(13) };
    const free = new Set((await findFreeUnits(range)).map((unit) => unit.code));
    for (const code of ['villa-1', 'villa-2', 'villa-3', 'villa-4', 'villa-5']) {
      const booked = await createReservation(stay([code], 10, 13, 6), SYSTEM).then(
        () => true,
        () => false,
      );
      expect(booked, code).toBe(free.has(code));
    }
  });

  it('filters by room type', async () => {
    const cottage = await createRoomType({ code: 'test-cottage', name: 'Test cottage' }, SYSTEM);
    await createUnit(
      { roomTypeId: cottage.id, code: 'test-cottage-1', name: 'Test cottage 1' },
      SYSTEM,
    );
    const range = { startsOn: day(1), endsOn: day(2) };
    expect((await findFreeUnits(range, cottage.id)).map((unit) => unit.code)).toEqual([
      'test-cottage-1',
    ]);
    expect(await findFreeUnits(range)).toHaveLength(6);
  });
});

describe('getUnitAvailability and conflict lookups', () => {
  it('says per unit whether it is free and what holds it', async () => {
    const { a, d, block } = await picture();
    const units = await getUnitAvailability({ startsOn: day(10), endsOn: day(13) });

    expect(units.map((entry) => [entry.unit.code, entry.unit.status, entry.isFree])).toEqual([
      ['villa-1', 'active', false],
      ['villa-2', 'active', false],
      ['villa-3', 'active', true],
      ['villa-4', 'active', true],
      ['villa-5', 'out_of_service', false],
    ]);
    expect(units[0]?.holders).toEqual([
      {
        allocationId: a.allocations[0]?.id,
        kind: 'reservation',
        unit: { id: villa('villa-1'), code: 'villa-1', name: 'Villa 1' },
        startsOn: day(10),
        endsOn: day(13),
        reservation: {
          id: a.id,
          reference: a.reference,
          status: 'confirmed',
          guestName: 'Test Guest One',
        },
        reason: null,
        externalReference: null,
      },
    ]);
    expect(units[1]?.holders).toEqual([
      {
        allocationId: block.id,
        kind: 'block',
        unit: { id: villa('villa-2'), code: 'villa-2', name: 'Villa 2' },
        startsOn: day(11),
        endsOn: day(13),
        reservation: null,
        reason: 'Repainting',
        externalReference: null,
      },
    ]);
    expect(units[4]?.holders.map((holder) => holder.reservation?.reference)).toEqual([d.reference]);

    // Out of service with nothing on it is still not free.
    const later = await getUnitAvailability(
      { startsOn: day(20), endsOn: day(21) },
      { unitIds: [villa('villa-5'), villa('villa-3')] },
    );
    expect(later.map((entry) => [entry.unit.code, entry.isFree, entry.holders.length])).toEqual([
      ['villa-3', true, 0],
      ['villa-5', false, 0],
    ]);
  });

  it('lists both holders when a range spans two stays', async () => {
    const { a, b } = await picture();
    const [first] = await getUnitAvailability(
      { startsOn: day(9), endsOn: day(20) },
      { unitIds: [villa('villa-1')] },
    );
    expect(first?.holders.map((holder) => holder.reservation?.reference)).toEqual([
      a.reference,
      b.reference,
    ]);
    expect(first?.holders.map((holder) => holder.reservation?.status)).toEqual([
      'confirmed',
      'tentative',
    ]);
  });

  it('finds the first conflict, or none', async () => {
    const { a, b, block } = await picture();

    const first = await findFirstConflict([villa('villa-1'), villa('villa-2')], {
      startsOn: day(11),
      endsOn: day(15),
    });
    expect(first?.reservation?.reference).toBe(a.reference);

    const blockFirst = await findFirstConflict([villa('villa-2')], {
      startsOn: day(12),
      endsOn: day(14),
    });
    expect(blockFirst).toMatchObject({ allocationId: block.id, kind: 'block' });

    // A reservation does not conflict with itself.
    const own = await findFirstConflict(
      [villa('villa-1')],
      { startsOn: day(11), endsOn: day(15) },
      { excludeReservationId: a.id },
    );
    expect(own?.reservation?.reference).toBe(b.reference);

    expect(
      await findFirstConflict([villa('villa-3'), villa('villa-4')], {
        startsOn: day(0),
        endsOn: day(60),
      }),
    ).toBeNull();
    expect(await findFirstConflict([], { startsOn: day(0), endsOn: day(60) })).toBeNull();
    // Touching is not a conflict.
    expect(
      await findFirstConflict([villa('villa-1')], { startsOn: day(13), endsOn: day(14) }),
    ).toBeNull();
  });

  it('lists what a unit holds from a day on', async () => {
    const { a, b } = await picture();
    const fromToday = await findHolders({ unitIds: [villa('villa-1')], from: day(0) });
    expect(fromToday.map((holder) => holder.reservation?.reference)).toEqual([
      a.reference,
      b.reference,
    ]);
    // A stay that ends on day 13 holds nothing on or after day 13.
    const later = await findHolders({ unitIds: [villa('villa-1')], from: day(13) });
    expect(later.map((holder) => holder.reservation?.reference)).toEqual([b.reference]);
    expect(await findHolders({ from: day(16) })).toEqual([]);
  });
});

describe('getCalendar', () => {
  it('returns units by days with the state of every night', async () => {
    const { a, b, d, block } = await picture();
    const calendar = await getCalendar({ startsOn: day(9), endsOn: day(17) });

    expect(calendar.startsOn).toBe(day(9));
    expect(calendar.endsOn).toBe(day(17));
    expect(calendar.days).toEqual([
      day(9),
      day(10),
      day(11),
      day(12),
      day(13),
      day(14),
      day(15),
      day(16),
    ]);
    expect(calendar.rows.map((row) => row.unit.code)).toEqual([
      'villa-1',
      'villa-2',
      'villa-3',
      'villa-4',
      'villa-5',
    ]);
    expect(calendar.rows.every((row) => row.cells.length === 8)).toBe(true);
    expect(calendar.rows[0]?.unit).toEqual({
      id: villa('villa-1'),
      code: 'villa-1',
      name: 'Villa 1',
      status: 'active',
      roomTypeId: calendar.rows[1]?.unit.roomTypeId,
      roomTypeName: 'Villa',
    });

    const states = calendar.rows.map((row) => row.cells.map((cell) => cell.state[0]).join(''));
    // f free, r reservation, b block        day:  9 10 11 12 13 14 15 16
    expect(states).toEqual([
      'frrrfrrf', // villa-1: A on 10-12, B on 14-15
      'ffbbffff', // villa-2: block on 11-12
      'ffffffff', // villa-3
      'ffffffff', // villa-4: the cancelled stay holds nothing
      'fffrffff', // villa-5: D on 12
    ]);
    expect(calendar.freeUnitsByDay).toEqual([4, 3, 2, 2, 4, 3, 3, 4]);

    const first = calendar.rows[0];
    expect(first?.allocations.map((allocation) => allocation.reservation?.reference)).toEqual([
      a.reference,
      b.reference,
    ]);
    expect(first?.cells.map((cell) => cell.allocationIndex)).toEqual([
      null,
      0,
      0,
      0,
      null,
      1,
      1,
      null,
    ]);
    expect(first?.cells.map((cell) => cell.isStart)).toEqual([
      false,
      true,
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(first?.cells.map((cell) => cell.isEnd)).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      true,
      false,
    ]);
    expect(calendar.rows[1]?.allocations[0]).toMatchObject({
      allocationId: block.id,
      kind: 'block',
      reason: 'Repainting',
      visibleFrom: day(11),
      visibleTo: day(13),
    });
    expect(calendar.rows[4]?.unit.status).toBe('out_of_service');
    expect(calendar.rows[4]?.allocations[0]?.reservation?.reference).toBe(d.reference);
  });

  it('clips allocations that run past the edges of the grid', async () => {
    const { a, b } = await picture();
    const calendar = await getCalendar({ startsOn: day(11), endsOn: day(15) });
    const row = calendar.rows[0];

    expect(row?.cells.map((cell) => cell.state)).toEqual([
      'reservation',
      'reservation',
      'free',
      'reservation',
    ]);
    expect(row?.allocations).toHaveLength(2);
    expect(row?.allocations[0]).toMatchObject({
      reservation: { reference: a.reference },
      startsOn: day(10),
      endsOn: day(13),
      visibleFrom: day(11),
      visibleTo: day(13),
    });
    expect(row?.allocations[1]).toMatchObject({
      reservation: { reference: b.reference },
      startsOn: day(14),
      endsOn: day(16),
      visibleFrom: day(14),
      visibleTo: day(15),
    });
    // The first cell is not the start of A (it began the day before) but the
    // second is its last night; B's only visible night is its first, not its last.
    expect(row?.cells.map((cell) => [cell.isStart, cell.isEnd])).toEqual([
      [false, false],
      [false, true],
      [false, false],
      [true, false],
    ]);
  });

  it('reads the whole grid in one query, whatever its size', async () => {
    await picture();
    // A separate connection that reports every statement it sends. It also
    // parses DATE columns the default way (as Date objects), which the
    // services must not depend on.
    const statements: string[] = [];
    const observed = postgres(process.env.DATABASE_URL ?? '', {
      max: 1,
      onnotice: () => {},
      debug: (_connection, query) => {
        statements.push(query);
      },
    });
    try {
      await observed`select 1`;

      statements.length = 0;
      const calendar = await getCalendar({ startsOn: day(0), endsOn: day(120) }, {}, observed);
      expect(statements).toHaveLength(1);
      expect(calendar.days).toHaveLength(120);
      expect(calendar.rows).toHaveLength(5);
      expect(calendar.rows.reduce((cells, row) => cells + row.cells.length, 0)).toBe(600);
      expect(calendar.rows[0]?.allocations[0]?.startsOn).toBe(day(10));

      statements.length = 0;
      const nights = await countFreeUnitsPerNight(
        { startsOn: day(0), endsOn: day(365) },
        {},
        observed,
      );
      expect(statements).toHaveLength(1);
      expect(nights[10]).toEqual({ date: day(10), sellableUnits: 4, takenUnits: 1, freeUnits: 3 });

      statements.length = 0;
      const units = await getUnitAvailability({ startsOn: day(0), endsOn: day(60) }, {}, observed);
      expect(statements).toHaveLength(1);
      expect(units).toHaveLength(5);

      statements.length = 0;
      await findFreeUnits({ startsOn: day(0), endsOn: day(60) }, undefined, observed);
      expect(statements).toHaveLength(1);
    } finally {
      await observed.end({ timeout: 5 });
    }
  });

  it('can show one room type, and validates the range', async () => {
    const cottage = await createRoomType({ code: 'test-cottage', name: 'Test cottage' }, SYSTEM);
    await createUnit(
      { roomTypeId: cottage.id, code: 'test-cottage-1', name: 'Test cottage 1' },
      SYSTEM,
    );
    const all = await getCalendar({ startsOn: day(0), endsOn: day(2) });
    const cottages = await getCalendar(
      { startsOn: day(0), endsOn: day(2) },
      { roomTypeId: cottage.id },
    );
    expect(all.rows).toHaveLength(6);
    expect(cottages.rows.map((row) => row.unit.code)).toEqual(['test-cottage-1']);
    expect(cottages.rows[0]?.unit.roomTypeName).toBe('Test cottage');
    expect(cottages.freeUnitsByDay).toEqual([1, 1]);

    await expect(getCalendar({ startsOn: day(0), endsOn: day(401) })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(getCalendar({ startsOn: day(2), endsOn: day(1) })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('agrees with countFreeUnitsPerNight on every day', async () => {
    const reservations: ReservationDetail[] = [];
    reservations.push(await createReservation(stay(['villa-1', 'villa-2'], 1, 4, 1), SYSTEM));
    reservations.push(await createReservation(stay(['villa-2'], 4, 9, 2), SYSTEM));
    reservations.push(await createReservation(stay(['villa-3'], 0, 30, 3), SYSTEM));
    await createBlock(
      {
        unitIds: [villa('villa-4'), villa('villa-5')],
        startsOn: day(6),
        endsOn: day(8),
        reason: 'Works',
      },
      SYSTEM,
    );
    const range = { startsOn: day(0), endsOn: day(31) };
    const calendar = await getCalendar(range);
    const counts = await countFreeUnitsPerNight(range);
    expect(counts.map((night) => night.date)).toEqual(calendar.days);
    expect(counts.map((night) => night.freeUnits)).toEqual(calendar.freeUnitsByDay);
    expect(reservations).toHaveLength(3);
  });
});
