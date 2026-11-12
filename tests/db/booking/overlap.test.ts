// The rule this product must never get wrong: one villa, one holder per night.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createBlock,
  createReservation,
  listBlocks,
  removeBlock,
  setUnitStatus,
  UnitUnavailableError,
  type CreateReservationInput,
} from '@/lib/booking';
import {
  allocationRows,
  closeDb,
  countDoubleBookedNights,
  day,
  resetBookingData,
  SYSTEM,
  tableCount,
  testGuest,
  villaIds,
} from './helpers';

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

async function expectUnavailable(action: Promise<unknown>): Promise<UnitUnavailableError> {
  const error = await action.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(UnitUnavailableError);
  return error as UnitUnavailableError;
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

describe('reservation against reservation', () => {
  it('rejects a stay that overlaps another on the same unit and says what is in the way', async () => {
    const first = await createReservation(stay(['villa-1'], 10, 14), SYSTEM);

    const error = await expectUnavailable(createReservation(stay(['villa-1'], 12, 16, 2), SYSTEM));

    expect(error.reason).toBe('taken');
    expect(error.unit).toEqual({ id: villa('villa-1'), code: 'villa-1', name: 'Villa 1' });
    expect(error.requested).toEqual({ startsOn: day(12), endsOn: day(16) });
    expect(error.conflicts).toHaveLength(1);
    expect(error.conflict).toMatchObject({
      kind: 'reservation',
      startsOn: day(10),
      endsOn: day(14),
      reservation: {
        id: first.id,
        reference: first.reference,
        status: 'confirmed',
        guestName: 'Test Guest One',
      },
    });
    expect(error.conflictingDates).toEqual({ startsOn: day(10), endsOn: day(14) });
    expect(error.message).toContain('Villa 1 is not free');
    expect(error.message).toContain(first.reference);

    // Nothing of the refused stay was saved: no reservation, no allocation, no guest.
    expect(await tableCount('reservations')).toBe(1);
    expect(await tableCount('stay_allocations')).toBe(1);
    expect(await tableCount('guests')).toBe(1);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it.each([
    ['the same nights', 10, 14],
    ['nights inside the stay', 11, 13],
    ['nights around the stay', 8, 16],
    ['the first night only', 9, 11],
    ['the last night only', 13, 15],
    ['a single night in the middle', 12, 13],
  ])('rejects %s', async (_label, from, to) => {
    await createReservation(stay(['villa-2'], 10, 14), SYSTEM);
    await expectUnavailable(createReservation(stay(['villa-2'], from, to, 2), SYSTEM));
    expect(await tableCount('reservations')).toBe(1);
  });

  it('allows back-to-back stays: one guest leaves on the day the next arrives', async () => {
    const middle = await createReservation(stay(['villa-1'], 10, 14), SYSTEM);
    const before = await createReservation(stay(['villa-1'], 7, 10, 2), SYSTEM);
    const after = await createReservation(stay(['villa-1'], 14, 16, 3), SYSTEM);

    expect([before.status, middle.status, after.status]).toEqual([
      'confirmed',
      'confirmed',
      'confirmed',
    ]);
    const rows = await allocationRows({ activeOnly: true });
    expect(rows.map((row) => [row.unitCode, row.startsOn, row.endsOn])).toEqual([
      ['villa-1', day(7), day(10)],
      ['villa-1', day(10), day(14)],
      ['villa-1', day(14), day(16)],
    ]);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('allows the same dates on different units', async () => {
    const references = new Set<string>();
    for (const [index, code] of ['villa-1', 'villa-2', 'villa-3', 'villa-4', 'villa-5'].entries()) {
      const reservation = await createReservation(stay([code], 20, 23, index + 1), SYSTEM);
      references.add(reservation.reference);
      expect(reservation.units.map((unit) => unit.code)).toEqual([code]);
    }
    expect(references.size).toBe(5);
    expect(await tableCount('stay_allocations')).toBe(5);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('treats a tentative stay as holding its nights', async () => {
    await createReservation(stay(['villa-3'], 5, 7, 1, { status: 'tentative' }), SYSTEM);
    const error = await expectUnavailable(createReservation(stay(['villa-3'], 6, 8, 2), SYSTEM));
    expect(error.conflict?.reservation?.status).toBe('tentative');
  });
});

describe('a reservation for several units', () => {
  it('holds every unit for the whole stay', async () => {
    const reservation = await createReservation(
      stay(['villa-3', 'villa-1', 'villa-2'], 30, 33),
      SYSTEM,
    );
    expect(reservation.units.map((unit) => unit.code)).toEqual(['villa-1', 'villa-2', 'villa-3']);
    expect(reservation.allocations).toHaveLength(3);
    expect(
      reservation.allocations.every(
        (allocation) =>
          allocation.isActive && allocation.startsOn === day(30) && allocation.endsOn === day(33),
      ),
    ).toBe(true);
  });

  it('is all-or-nothing when one of its units is taken', async () => {
    const holder = await createReservation(stay(['villa-2'], 31, 32), SYSTEM);

    const error = await expectUnavailable(
      createReservation(stay(['villa-1', 'villa-2', 'villa-3'], 30, 33, 2), SYSTEM),
    );

    expect(error.unit?.code).toBe('villa-2');
    expect(error.conflict?.reservation?.reference).toBe(holder.reference);
    // villa-1 and villa-3 were free, and still nothing was written for them.
    const rows = await allocationRows();
    expect(rows.map((row) => row.unitCode)).toEqual(['villa-2']);
    expect(await tableCount('reservations')).toBe(1);
    expect(await tableCount('guests')).toBe(1);
  });

  it('reports every conflict when several units are taken', async () => {
    await createReservation(stay(['villa-4'], 41, 43), SYSTEM);
    await createBlock(
      { unitIds: [villa('villa-5')], startsOn: day(40), endsOn: day(42), reason: 'Painting' },
      SYSTEM,
    );

    const error = await expectUnavailable(
      createReservation(stay(['villa-4', 'villa-5', 'villa-1'], 40, 44, 2), SYSTEM),
    );

    expect(error.conflicts.map((conflict) => [conflict.unit.code, conflict.kind])).toEqual([
      ['villa-5', 'block'],
      ['villa-4', 'reservation'],
    ]);
    expect(error.unit?.code).toBe('villa-5');
  });

  it('refuses the same unit twice in one reservation', async () => {
    await expect(
      createReservation(stay(['villa-1', 'villa-1'], 50, 52), SYSTEM),
    ).rejects.toMatchObject({
      kind: 'validation',
      formErrors: [],
      fieldErrors: { unitIds: ['The same villa was chosen twice.'] },
    });
    expect(await tableCount('reservations')).toBe(0);
  });
});

describe('block against reservation, in both orders', () => {
  it('refuses a block over a reservation', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);

    const error = await expectUnavailable(
      createBlock(
        { unitIds: [villa('villa-1')], startsOn: day(12), endsOn: day(15), reason: 'Repairs' },
        SYSTEM,
      ),
    );

    expect(error.unit?.code).toBe('villa-1');
    expect(error.conflict).toMatchObject({
      kind: 'reservation',
      reservation: { reference: reservation.reference },
    });
    expect(await listBlocks({ includeRemoved: true })).toEqual([]);
  });

  it('refuses a reservation over a block and names the reason', async () => {
    const [block] = await createBlock(
      { unitIds: [villa('villa-2')], startsOn: day(10), endsOn: day(13), reason: 'Roof repairs' },
      SYSTEM,
    );

    const error = await expectUnavailable(createReservation(stay(['villa-2'], 11, 12), SYSTEM));

    expect(error.conflict).toMatchObject({
      allocationId: block?.id,
      kind: 'block',
      reason: 'Roof repairs',
      reservation: null,
      startsOn: day(10),
      endsOn: day(13),
    });
    expect(error.message).toContain('Roof repairs');
    expect(await tableCount('reservations')).toBe(0);
    expect(await tableCount('guests')).toBe(0);
  });

  it('lets a stay touch a block on either side', async () => {
    await createBlock(
      { unitIds: [villa('villa-3')], startsOn: day(10), endsOn: day(13), reason: 'Repairs' },
      SYSTEM,
    );
    await createReservation(stay(['villa-3'], 8, 10), SYSTEM);
    await createReservation(stay(['villa-3'], 13, 15, 2), SYSTEM);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('is all-or-nothing for a block on several units', async () => {
    await createReservation(stay(['villa-2'], 20, 22), SYSTEM);
    await expectUnavailable(
      createBlock(
        {
          unitIds: [villa('villa-1'), villa('villa-2'), villa('villa-3')],
          startsOn: day(19),
          endsOn: day(23),
          reason: 'Fumigation',
        },
        SYSTEM,
      ),
    );
    expect(await listBlocks({ includeRemoved: true })).toEqual([]);
  });

  it('refuses a block over another block, and frees the nights when a block is removed', async () => {
    const [block] = await createBlock(
      { unitIds: [villa('villa-4')], startsOn: day(5), endsOn: day(9), reason: 'Family visit' },
      SYSTEM,
    );
    if (!block) throw new Error('No block was created.');
    await expectUnavailable(
      createBlock(
        { unitIds: [villa('villa-4')], startsOn: day(8), endsOn: day(10), reason: 'Second' },
        SYSTEM,
      ),
    );
    await expectUnavailable(createReservation(stay(['villa-4'], 6, 8), SYSTEM));

    const removed = await removeBlock(block.id, SYSTEM);
    expect(removed.isActive).toBe(false);

    const reservation = await createReservation(stay(['villa-4'], 6, 8), SYSTEM);
    expect(reservation.units.map((unit) => unit.code)).toEqual(['villa-4']);
    // The removed block is kept as history and no longer listed by default.
    expect(await listBlocks()).toEqual([]);
    expect((await listBlocks({ includeRemoved: true })).map((item) => item.id)).toEqual([block.id]);
  });
});

describe('a unit that is out of service', () => {
  it('refuses new reservations and blocks, and accepts them again once back in service', async () => {
    await setUnitStatus(villa('villa-5'), { status: 'out_of_service' }, SYSTEM);

    const refused = await expectUnavailable(createReservation(stay(['villa-5'], 3, 5), SYSTEM));
    expect(refused.reason).toBe('out_of_service');
    expect(refused.unit).toEqual({ id: villa('villa-5'), code: 'villa-5', name: 'Villa 5' });
    expect(refused.conflicts).toEqual([]);
    expect(refused.message).toContain('Villa 5 is out of service');

    const refusedBlock = await expectUnavailable(
      createBlock(
        { unitIds: [villa('villa-5')], startsOn: day(3), endsOn: day(5), reason: 'Repairs' },
        SYSTEM,
      ),
    );
    expect(refusedBlock.reason).toBe('out_of_service');

    // As part of a larger reservation it sinks the whole reservation.
    await expectUnavailable(createReservation(stay(['villa-1', 'villa-5'], 3, 5), SYSTEM));
    expect(await tableCount('reservations')).toBe(0);
    expect(await tableCount('stay_allocations')).toBe(0);
    expect(await tableCount('guests')).toBe(0);

    await setUnitStatus(villa('villa-5'), { status: 'active' }, SYSTEM);
    const accepted = await createReservation(stay(['villa-5'], 3, 5), SYSTEM);
    expect(accepted.units.map((unit) => unit.code)).toEqual(['villa-5']);
  });

  it('is refused by the database itself when the service check is bypassed', async () => {
    // A stay written on the unit in the same moment it goes out of service
    // meets the trigger (SQLSTATE SH001), which the service reports the same way.
    const { db } = await import('@/lib/db');
    await db()`update app.units set status = 'out_of_service' where id = ${villa('villa-4')}`;
    await expect(
      db()`
        insert into app.stay_allocations (unit_id, kind, starts_on, ends_on, reason)
        values (${villa('villa-4')}, 'block', ${day(1)}, ${day(2)}, 'Direct insert')
      `,
    ).rejects.toMatchObject({ code: 'SH001' });
  });
});
