// Property settings, room types, units and rate plans.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelReservation,
  ConflictError,
  createBlock,
  createRatePlan,
  createReservation,
  createRoomType,
  createUnit,
  getProperty,
  getRatePlan,
  getRoomType,
  getUnit,
  getUnitsByIds,
  listRatePlans,
  listRoomTypes,
  listSourceChannels,
  listUnits,
  NotFoundError,
  publishRatePlan,
  removeBlock,
  setRatePlanPublished,
  setUnitStatus,
  updatePropertySettings,
  updateRatePlan,
  updateRoomType,
  updateUnit,
  ValidationError,
  type AllocationHolder,
} from '@/lib/booking';
import { db } from '@/lib/db';
import { auditRows, closeDb, day, resetBookingData, SYSTEM, testGuest, villaIds } from './helpers';

let villas: Record<string, string>;
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

function villa(code: string): string {
  const id = villas[code];
  if (!id) throw new Error(`No unit ${code} in the base data.`);
  return id;
}

async function fieldErrorsOf(action: Promise<unknown>): Promise<Record<string, string[]>> {
  const error = await action.then(
    () => {
      throw new Error('Expected the call to be refused, but it succeeded.');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors;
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

describe('property settings', () => {
  it('reads the seeded property: nothing confirmed that the owner has not confirmed', async () => {
    const property = await getProperty();
    expect(property).toMatchObject({
      slug: 'siri-homestay',
      name: 'Siri Homestay',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      checkInTime: null,
      checkOutTime: null,
      minNights: 1,
      maxNights: 30,
      bookingWindowDays: 365,
      maxGuestsPerEnquiry: 40,
      publicAvailability: false,
      notifyEmail: null,
      contactPhone: null,
    });
  });

  it('updates only the fields given', async () => {
    const updated = await updatePropertySettings(
      {
        checkInTime: '13:00',
        checkOutTime: '11:00',
        minNights: 2,
        maxNights: 14,
        bookingWindowDays: 180,
        maxGuestsPerEnquiry: 25,
        publicAvailability: true,
        notifyEmail: 'Owner@Example.com',
        contactPhone: '+91 00000 00000',
      },
      SYSTEM,
    );
    expect(updated).toMatchObject({
      checkInTime: '13:00',
      checkOutTime: '11:00',
      minNights: 2,
      maxNights: 14,
      bookingWindowDays: 180,
      maxGuestsPerEnquiry: 25,
      publicAvailability: true,
      notifyEmail: 'Owner@Example.com',
      contactPhone: '+91 00000 00000',
    });

    const partial = await updatePropertySettings({ publicAvailability: false }, SYSTEM);
    expect(partial).toMatchObject({
      checkInTime: '13:00',
      minNights: 2,
      publicAvailability: false,
      notifyEmail: 'Owner@Example.com',
    });

    const cleared = await updatePropertySettings(
      { checkInTime: null, notifyEmail: '', contactPhone: null },
      SYSTEM,
    );
    expect(cleared).toMatchObject({
      checkInTime: null,
      checkOutTime: '11:00',
      notifyEmail: null,
      contactPhone: null,
    });
    expect(await getProperty()).toEqual(cleared);
  });

  it('validates every setting', async () => {
    const errors = await fieldErrorsOf(
      updatePropertySettings(
        {
          checkInTime: '1pm',
          checkOutTime: '25:00',
          minNights: 0,
          maxNights: 1.5,
          bookingWindowDays: 0,
          maxGuestsPerEnquiry: -3,
          notifyEmail: 'owner',
          contactPhone: 'phone',
        },
        SYSTEM,
      ),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'bookingWindowDays',
      'checkInTime',
      'checkOutTime',
      'contactPhone',
      'maxGuestsPerEnquiry',
      'maxNights',
      'minNights',
      'notifyEmail',
    ]);

    // The longest stay cannot drop below the shortest, also across two calls.
    expect(
      await fieldErrorsOf(updatePropertySettings({ minNights: 5, maxNights: 3 }, SYSTEM)),
    ).toHaveProperty('maxNights');
    await updatePropertySettings({ minNights: 5 }, SYSTEM);
    expect(await fieldErrorsOf(updatePropertySettings({ maxNights: 4 }, SYSTEM))).toHaveProperty(
      'maxNights',
    );
    expect(await getProperty()).toMatchObject({ minNights: 5, maxNights: 30 });
  });

  it('writes nothing when nothing changes', async () => {
    const before = await getProperty();
    const same = await updatePropertySettings(
      { minNights: 1, publicAvailability: false, notifyEmail: null },
      SYSTEM,
    );
    expect(same).toEqual(before);
    expect(await auditRows({ action: 'property.update' })).toEqual([]);
    expect(await updatePropertySettings({}, SYSTEM)).toEqual(before);
  });
});

describe('room types', () => {
  it('lists the seeded villa type with its units', async () => {
    const types = await listRoomTypes();
    expect(types).toHaveLength(1);
    expect(types[0]).toMatchObject({
      code: 'villa',
      name: 'Villa',
      baseOccupancy: null,
      maxOccupancy: null,
      isPublished: true,
      unitCount: 5,
      activeUnitCount: 5,
    });
    await setUnitStatus(villa('villa-5'), { status: 'out_of_service' }, SYSTEM);
    expect((await listRoomTypes())[0]).toMatchObject({ unitCount: 5, activeUnitCount: 4 });
  });

  it('creates, updates and filters room types', async () => {
    const created = await createRoomType(
      { code: 'test-dorm', name: ' Test dormitory ', summary: '', maxOccupancy: 12, sortOrder: 5 },
      SYSTEM,
    );
    expect(created).toMatchObject({
      code: 'test-dorm',
      name: 'Test dormitory',
      summary: null,
      baseOccupancy: null,
      maxOccupancy: 12,
      isPublished: false,
      sortOrder: 5,
      unitCount: 0,
    });
    expect((await listRoomTypes()).map((type) => type.code)).toEqual(['villa', 'test-dorm']);
    expect((await listRoomTypes({ publishedOnly: true })).map((type) => type.code)).toEqual([
      'villa',
    ]);

    const updated = await updateRoomType(
      created.id,
      { name: 'Test bunk room', baseOccupancy: 8, isPublished: true, summary: 'Shared room' },
      SYSTEM,
    );
    expect(updated).toMatchObject({
      name: 'Test bunk room',
      baseOccupancy: 8,
      maxOccupancy: 12,
      isPublished: true,
      summary: 'Shared room',
      code: 'test-dorm',
    });
    expect(await getRoomType(created.id)).toEqual(updated);

    const cleared = await updateRoomType(created.id, { summary: null, maxOccupancy: null }, SYSTEM);
    expect(cleared).toMatchObject({ summary: null, maxOccupancy: null, baseOccupancy: 8 });
  });

  it('validates room types and refuses a duplicate code', async () => {
    expect(
      await fieldErrorsOf(createRoomType({ code: 'Test Dorm', name: '' }, SYSTEM)),
    ).toMatchObject({ code: expect.any(Array), name: ['Enter a name.'] });
    expect(
      await fieldErrorsOf(
        createRoomType(
          { code: 'test-dorm', name: 'Test', baseOccupancy: 4, maxOccupancy: 2 },
          SYSTEM,
        ),
      ),
    ).toHaveProperty('maxOccupancy');
    expect(
      await fieldErrorsOf(createRoomType({ code: 'villa', name: 'Another villa' }, SYSTEM)),
    ).toEqual({
      code: ['Another room type already uses the code "villa". Choose a different code.'],
    });

    const created = await createRoomType(
      { code: 'test-dorm', name: 'Test', maxOccupancy: 4 },
      SYSTEM,
    );
    expect(
      await fieldErrorsOf(updateRoomType(created.id, { baseOccupancy: 6 }, SYSTEM)),
    ).toHaveProperty('maxOccupancy');
    await expect(updateRoomType(UNKNOWN_ID, { name: 'Nothing' }, SYSTEM)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(getRoomType(UNKNOWN_ID)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('units', () => {
  it('lists the five seeded villas in order', async () => {
    const units = await listUnits();
    expect(units.map((unit) => [unit.code, unit.name, unit.status, unit.roomTypeCode])).toEqual([
      ['villa-1', 'Villa 1', 'active', 'villa'],
      ['villa-2', 'Villa 2', 'active', 'villa'],
      ['villa-3', 'Villa 3', 'active', 'villa'],
      ['villa-4', 'Villa 4', 'active', 'villa'],
      ['villa-5', 'Villa 5', 'active', 'villa'],
    ]);
    const some = await getUnitsByIds([villa('villa-4'), villa('villa-2'), UNKNOWN_ID]);
    expect(some.map((unit) => unit.code)).toEqual(['villa-2', 'villa-4']);
    expect(await getUnitsByIds([])).toEqual([]);
  });

  it('creates and updates a unit', async () => {
    const [villaType] = await listRoomTypes();
    if (!villaType) throw new Error('The villa room type is missing.');
    const created = await createUnit(
      { roomTypeId: villaType.id, code: 'test-villa-6', name: 'Test villa 6', sortOrder: 6 },
      SYSTEM,
    );
    expect(created).toMatchObject({
      code: 'test-villa-6',
      name: 'Test villa 6',
      status: 'active',
      sortOrder: 6,
      notes: null,
      roomTypeId: villaType.id,
      roomTypeName: 'Villa',
    });
    expect((await listUnits()).map((unit) => unit.code).at(-1)).toBe('test-villa-6');
    expect((await listUnits({ status: 'active' })).length).toBe(6);

    const dorm = await createRoomType({ code: 'test-dorm', name: 'Test dormitory' }, SYSTEM);
    const updated = await updateUnit(
      created.id,
      { name: 'Test bunk 1', roomTypeId: dorm.id, notes: 'Under the mango tree', sortOrder: 9 },
      SYSTEM,
    );
    expect(updated).toMatchObject({
      name: 'Test bunk 1',
      roomTypeId: dorm.id,
      roomTypeCode: 'test-dorm',
      notes: 'Under the mango tree',
      sortOrder: 9,
      code: 'test-villa-6',
    });
    expect((await listUnits({ roomTypeId: dorm.id })).map((unit) => unit.code)).toEqual([
      'test-villa-6',
    ]);
    expect(await getUnit(created.id)).toEqual(updated);
  });

  it('validates units and refuses a duplicate code', async () => {
    const [villaType] = await listRoomTypes();
    if (!villaType) throw new Error('The villa room type is missing.');
    expect(
      await fieldErrorsOf(createUnit({ roomTypeId: 'x', code: 'A B', name: ' ' }, SYSTEM)),
    ).toMatchObject({
      roomTypeId: expect.any(Array),
      code: expect.any(Array),
      name: expect.any(Array),
    });
    expect(
      await fieldErrorsOf(
        createUnit({ roomTypeId: villaType.id, code: 'villa-1', name: 'Villa 1 again' }, SYSTEM),
      ),
    ).toEqual({ code: ['Another unit already uses the code "villa-1". Choose a different code.'] });
    expect(
      await fieldErrorsOf(
        createUnit({ roomTypeId: UNKNOWN_ID, code: 'test-villa-7', name: 'Test villa 7' }, SYSTEM),
      ),
    ).toHaveProperty('roomTypeId');
    await expect(updateUnit(UNKNOWN_ID, { name: 'Nothing' }, SYSTEM)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await listUnits()).toHaveLength(5);
  });
});

describe('taking a unit out of service', () => {
  it('goes ahead when the unit holds nothing from today on', async () => {
    // A stay that ended this morning and a cancelled future stay strand nothing.
    await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-1')],
        checkIn: day(-3),
        checkOut: day(0),
        adults: 2,
        channelCode: 'phone',
        status: 'confirmed',
      },
      SYSTEM,
    );
    const future = await createReservation(
      {
        guest: testGuest(2),
        unitIds: [villa('villa-1')],
        checkIn: day(10),
        checkOut: day(12),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    await cancelReservation(future.id, { reason: 'Changed plans' }, SYSTEM);

    const result = await setUnitStatus(villa('villa-1'), { status: 'out_of_service' }, SYSTEM);
    expect(result.unit.status).toBe('out_of_service');
    expect(result.heldAllocations).toEqual([]);
    expect((await listUnits({ status: 'out_of_service' })).map((unit) => unit.code)).toEqual([
      'villa-1',
    ]);
  });

  it('is refused while the unit still holds stays or blocks, and lists them', async () => {
    const inHouse = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-2')],
        checkIn: day(-1),
        checkOut: day(1),
        adults: 2,
        channelCode: 'phone',
        status: 'confirmed',
      },
      SYSTEM,
    );
    const [block] = await createBlock(
      { unitIds: [villa('villa-2')], startsOn: day(20), endsOn: day(22), reason: 'Painting' },
      SYSTEM,
    );

    const error = await setUnitStatus(villa('villa-2'), { status: 'out_of_service' }, SYSTEM).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(ConflictError);
    const conflict = error as ConflictError;
    expect(conflict.code).toBe('unit_has_future_allocations');
    expect(conflict.message).toContain('Villa 2 still holds 2 stays or blocks');
    const held = conflict.details.heldAllocations as AllocationHolder[];
    expect(held.map((holder) => [holder.kind, holder.startsOn, holder.endsOn])).toEqual([
      ['reservation', day(-1), day(1)],
      ['block', day(20), day(22)],
    ]);
    expect(held[0]?.reservation?.reference).toBe(inHouse.reference);
    expect(held[1]?.allocationId).toBe(block?.id);
    expect((await getUnit(villa('villa-2'))).status).toBe('active');
    expect(await auditRows({ action: 'unit.status' })).toEqual([]);
  });

  it('goes ahead when told to, keeps what the unit holds and reports it', async () => {
    const reservation = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-3')],
        checkIn: day(5),
        checkOut: day(8),
        adults: 2,
        channelCode: 'phone',
        status: 'confirmed',
      },
      SYSTEM,
    );

    const result = await setUnitStatus(
      villa('villa-3'),
      { status: 'out_of_service', allowExistingAllocations: true },
      SYSTEM,
    );

    expect(result.unit.status).toBe('out_of_service');
    expect(result.heldAllocations.map((holder) => holder.reservation?.reference)).toEqual([
      reservation.reference,
    ]);
    // The stay is untouched and can still be cancelled; nothing new can be added.
    const rows = await db()<{ isActive: boolean }[]>`
      select is_active as "isActive" from app.stay_allocations
      where reservation_id = ${reservation.id}
    `;
    expect(rows).toEqual([{ isActive: true }]);
    await cancelReservation(reservation.id, { reason: 'Villa closed for repairs' }, SYSTEM);

    const back = await setUnitStatus(villa('villa-3'), { status: 'active' }, SYSTEM);
    expect(back).toMatchObject({ unit: { status: 'active' }, heldAllocations: [] });
  });

  it('can be decided after a block is lifted, and is a no-op when already in that state', async () => {
    const [block] = await createBlock(
      { unitIds: [villa('villa-4')], startsOn: day(2), endsOn: day(4), reason: 'Plumbing' },
      SYSTEM,
    );
    if (!block) throw new Error('No block was created.');
    await expect(
      setUnitStatus(villa('villa-4'), { status: 'out_of_service' }, SYSTEM),
    ).rejects.toBeInstanceOf(ConflictError);
    await removeBlock(block.id, SYSTEM);
    await setUnitStatus(villa('villa-4'), { status: 'out_of_service' }, SYSTEM);

    const again = await setUnitStatus(villa('villa-4'), { status: 'out_of_service' }, SYSTEM);
    expect(again.unit.status).toBe('out_of_service');
    expect(await auditRows({ action: 'unit.status' })).toHaveLength(1);

    await expect(
      setUnitStatus(UNKNOWN_ID, { status: 'out_of_service' }, SYSTEM),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      setUnitStatus(villa('villa-4'), { status: 'broken' as never }, SYSTEM),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('source channels', () => {
  it('lists where a booking can come from, with nothing connected', async () => {
    const channels = await listSourceChannels();
    expect(
      channels.map((channel) => [channel.code, channel.kind, channel.connectionStatus]),
    ).toEqual([
      ['direct_website', 'direct', 'not_applicable'],
      ['other', 'offline', 'not_applicable'],
      ['phone', 'offline', 'not_applicable'],
      ['walk_in', 'offline', 'not_applicable'],
      ['whatsapp', 'offline', 'not_applicable'],
      ['airbnb', 'ota', 'not_connected'],
      ['makemytrip', 'ota', 'not_connected'],
    ]);
    expect(channels.find((channel) => channel.code === 'phone')).toMatchObject({
      name: 'Phone',
      isActive: true,
    });

    // Entering a booking with an OTA as its source changes nothing about the channel.
    await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-1')],
        checkIn: day(3),
        checkOut: day(5),
        adults: 2,
        channelCode: 'airbnb',
        externalReference: 'TEST-HM-1',
      },
      SYSTEM,
    );
    expect(await listSourceChannels({ activeOnly: true })).toEqual(channels);
  });
});

describe('rate plans', () => {
  it('keeps the two seeded tariffs as unpublished drafts', async () => {
    const plans = await listRatePlans();
    expect(plans).toHaveLength(2);
    expect(plans.every((plan) => !plan.isPublished)).toBe(true);
    expect(plans.map((plan) => [plan.basis, plan.amountMinor, plan.currency]).sort()).toEqual([
      ['per_person_per_night', 250_000, 'INR'],
      ['per_unit_per_night', 600_000, 'INR'],
    ]);
    expect(await listRatePlans({ publishedOnly: true })).toEqual([]);
  });

  it('creates a draft, updates it, publishes and withdraws it', async () => {
    const [villaType] = await listRoomTypes();
    if (!villaType) throw new Error('The villa room type is missing.');

    const draft = await createRatePlan(
      {
        name: 'Test weekday rate',
        basis: 'per_unit_per_night',
        amountMinor: 450_000,
        roomTypeId: villaType.id,
        includes: 'Breakfast',
        conditions: 'Monday to Thursday',
        validFrom: day(0),
        validTo: day(90),
      },
      SYSTEM,
    );
    expect(draft).toMatchObject({
      name: 'Test weekday rate',
      basis: 'per_unit_per_night',
      amountMinor: 450_000,
      currency: 'INR',
      roomTypeId: villaType.id,
      roomTypeName: 'Villa',
      includes: 'Breakfast',
      conditions: 'Monday to Thursday',
      sourceNote: null,
      isPublished: false,
      validFrom: day(0),
      validTo: day(90),
    });

    const updated = await updateRatePlan(
      draft.id,
      { amountMinor: 500_000, roomTypeId: null, includes: '', validTo: null },
      SYSTEM,
    );
    expect(updated).toMatchObject({
      amountMinor: 500_000,
      roomTypeId: null,
      roomTypeName: null,
      includes: null,
      validFrom: day(0),
      validTo: null,
      conditions: 'Monday to Thursday',
      isPublished: false,
    });

    const published = await publishRatePlan(draft.id, SYSTEM);
    expect(published.isPublished).toBe(true);
    expect((await listRatePlans({ publishedOnly: true })).map((plan) => plan.id)).toEqual([
      draft.id,
    ]);
    // Published plans are listed first.
    expect((await listRatePlans())[0]?.id).toBe(draft.id);
    // Publishing again changes nothing.
    await publishRatePlan(draft.id, SYSTEM);
    expect(await auditRows({ action: 'rate_plan.publish' })).toHaveLength(1);

    const withdrawn = await setRatePlanPublished(draft.id, false, SYSTEM);
    expect(withdrawn.isPublished).toBe(false);
    expect(await getRatePlan(draft.id)).toEqual(withdrawn);
    expect(await listRatePlans({ roomTypeId: villaType.id })).toEqual([]);
  });

  it('validates rate plans', async () => {
    const errors = await fieldErrorsOf(
      createRatePlan(
        {
          name: ' ',
          basis: 'per_week' as never,
          amountMinor: -1,
          roomTypeId: 'x',
          validFrom: 'soon',
        },
        SYSTEM,
      ),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'amountMinor',
      'basis',
      'name',
      'roomTypeId',
      'validFrom',
    ]);
    expect(
      await fieldErrorsOf(
        createRatePlan(
          {
            name: 'Test rate',
            basis: 'per_person_per_night',
            amountMinor: 100,
            validFrom: day(10),
            validTo: day(9),
          },
          SYSTEM,
        ),
      ),
    ).toEqual({ validTo: ['The last day cannot be before the first day.'] });
    expect(
      await fieldErrorsOf(
        createRatePlan(
          {
            name: 'Test rate',
            basis: 'per_person_per_night',
            amountMinor: 100,
            roomTypeId: UNKNOWN_ID,
          },
          SYSTEM,
        ),
      ),
    ).toHaveProperty('roomTypeId');

    const plan = await createRatePlan(
      { name: 'Test rate', basis: 'per_person_per_night', amountMinor: 100, validFrom: day(10) },
      SYSTEM,
    );
    expect(
      await fieldErrorsOf(updateRatePlan(plan.id, { validTo: day(5) }, SYSTEM)),
    ).toHaveProperty('validTo');
    // A rate valid for a single day is fine: the last day is inclusive.
    expect((await updateRatePlan(plan.id, { validTo: day(10) }, SYSTEM)).validTo).toBe(day(10));
    await expect(updateRatePlan(UNKNOWN_ID, { name: 'Nothing' }, SYSTEM)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(publishRatePlan(UNKNOWN_ID, SYSTEM)).rejects.toBeInstanceOf(NotFoundError);
  });
});
