import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/lib/audit';
import {
  cancelReservation,
  changeReservationDates,
  changeReservationUnits,
  ConflictError,
  createBlock,
  createReservation,
  createReservationInTx,
  findOrCreateGuest,
  findReservationByExternalReference,
  getReservation,
  getReservationByReference,
  InvalidTransitionError,
  isReference,
  listArrivals,
  listDepartures,
  listReservations,
  NotFoundError,
  recordReservationPayment,
  reopenCancelledReservation,
  RESERVATION_STATUSES,
  RESERVATION_TRANSITIONS,
  setReservationStatus,
  setUnitStatus,
  UnitUnavailableError,
  updateReservationDetails,
  ValidationError,
  withTransaction,
  type CreateReservationInput,
  type ReservationDetail,
  type ReservationStatus,
} from '@/lib/booking';
import { db } from '@/lib/db';
import {
  allocationRows,
  auditRows,
  closeDb,
  countDoubleBookedNights,
  day,
  ensureAdmin,
  IP_HASH,
  removeAdmin,
  resetBookingData,
  SYSTEM,
  tableCount,
  testGuest,
  villaIds,
} from './helpers';

let villas: Record<string, string>;
let admin: Actor & { kind: 'admin' };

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

async function caught(action: Promise<unknown>): Promise<unknown> {
  return action.then(
    () => {
      throw new Error('Expected the call to be refused, but it succeeded.');
    },
    (reason: unknown) => reason,
  );
}

async function fieldErrorsOf(action: Promise<unknown>): Promise<Record<string, string[]>> {
  const error = await caught(action);
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors;
}

/** Puts a reservation into a status directly, to test moves out of every status. */
async function forceStatus(reservationId: string, status: ReservationStatus): Promise<void> {
  const holds = !['cancelled', 'no_show'].includes(status);
  await db().begin(async (tx) => {
    await tx`
      update app.reservations
      set status = ${status},
          cancelled_at = ${status === 'cancelled' ? tx`now()` : null}
      where id = ${reservationId}
    `;
    await tx`
      update app.stay_allocations set is_active = ${holds} where reservation_id = ${reservationId}
    `;
  });
}

beforeAll(async () => {
  await resetBookingData();
  villas = await villaIds();
  admin = await ensureAdmin();
});
beforeEach(resetBookingData);
afterAll(async () => {
  await resetBookingData();
  await removeAdmin();
  await closeDb();
});

describe('createReservation', () => {
  it('saves the reservation, its guest and one allocation per unit', async () => {
    const reservation = await createReservation(
      stay(['villa-2', 'villa-1'], 10, 13, 1, {
        adults: 4,
        children: 2,
        channelCode: 'whatsapp',
        quotedTotalMinor: 1_800_000,
        notes: '  Anniversary. Late arrival.  ',
        status: undefined,
      }),
      admin,
      IP_HASH,
    );

    expect(isReference(reservation.reference, 'reservation')).toBe(true);
    expect(reservation).toMatchObject({
      status: 'tentative',
      checkIn: day(10),
      checkOut: day(13),
      nights: 3,
      adults: 4,
      children: 2,
      quotedTotalMinor: 1_800_000,
      currency: 'INR',
      paymentStatus: 'not_requested',
      notes: 'Anniversary. Late arrival.',
      externalReference: null,
      enquiryId: null,
      enquiry: null,
      cancelledAt: null,
      cancellationReason: null,
      createdBy: admin.adminId,
      channel: { code: 'whatsapp', name: 'WhatsApp', kind: 'offline' },
      guest: {
        fullName: 'Test Guest One',
        email: 'test.guest.one@example.com',
        phone: '+91 00000 00001',
        phoneNormalised: '+910000000001',
      },
    });
    expect(reservation.units.map((unit) => unit.code)).toEqual(['villa-1', 'villa-2']);
    expect(reservation.allocations.map((allocation) => allocation.unit.code)).toEqual([
      'villa-1',
      'villa-2',
    ]);
    expect(reservation.createdAt).toBeInstanceOf(Date);
    expect(reservation.auditTrail.map((entry) => entry.action)).toEqual(['reservation.create']);

    const stored = await getReservation(reservation.id);
    expect(stored).toEqual(reservation);
  });

  it('accepts an existing guest by id and never duplicates the guest', async () => {
    const { guest } = await findOrCreateGuest(testGuest(2), SYSTEM);
    const first = await createReservation(
      { ...stay(['villa-1'], 5, 7), guest: undefined, guestId: guest.id },
      SYSTEM,
    );
    const second = await createReservation(stay(['villa-2'], 5, 7, 2), SYSTEM);
    expect(first.guest.id).toBe(guest.id);
    expect(second.guest.id).toBe(guest.id);
    expect(await tableCount('guests')).toBe(1);
  });

  it('accepts a stay that began in the past: a walk-in is recorded the next morning', async () => {
    const reservation = await createReservation(
      stay(['villa-3'], -2, 1, 1, { channelCode: 'walk_in' }),
      SYSTEM,
    );
    expect(reservation.checkIn).toBe(day(-2));
    expect(reservation.channel.code).toBe('walk_in');
  });

  it('returns a message for every field that is wrong', async () => {
    const errors = await fieldErrorsOf(
      createReservation(
        {
          guest: { fullName: 'T', email: 'not-an-email', phone: '12' },
          unitIds: [],
          checkIn: '2027-02-30',
          checkOut: '',
          adults: 0,
          children: -1,
          channelCode: '',
          quotedTotalMinor: -5,
          status: 'checked_in' as never,
        },
        SYSTEM,
      ),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'adults',
      'channelCode',
      'checkIn',
      'checkOut',
      'children',
      'guest.email',
      'guest.fullName',
      'guest.phone',
      'quotedTotalMinor',
      'status',
      'unitIds',
    ]);
    expect(errors.unitIds).toEqual(['Choose at least one villa.']);
    expect(errors.adults).toEqual(['At least one adult is needed.']);
    expect(errors['guest.email']).toEqual(['Enter an email address like name@example.com.']);
    expect(await tableCount('reservations')).toBe(0);
    expect(await tableCount('guests')).toBe(0);
  });

  it('checks the dates, the channel, the units and the guest against the database', async () => {
    expect(await fieldErrorsOf(createReservation(stay(['villa-1'], 5, 5), SYSTEM))).toEqual({
      checkOut: ['Check-out must be after check-in.'],
    });
    expect(await fieldErrorsOf(createReservation(stay(['villa-1'], 7, 5), SYSTEM))).toEqual({
      checkOut: ['Check-out must be after check-in.'],
    });
    expect(await fieldErrorsOf(createReservation(stay(['villa-1'], 5, 400), SYSTEM))).toEqual({
      checkOut: ['A stay can be at most 365 nights. Check the dates.'],
    });
    expect(await fieldErrorsOf(createReservation(stay(['villa-1'], 4000, 4002), SYSTEM))).toEqual({
      checkIn: ['That check-in date is more than three years away. Check the year.'],
    });
    expect(
      await fieldErrorsOf(
        createReservation(stay(['villa-1'], 5, 7, 1, { channelCode: 'carrier_pigeon' }), SYSTEM),
      ),
    ).toEqual({ channelCode: ['Choose where the booking came from.'] });

    const unknownId = '00000000-0000-4000-8000-000000000000';
    expect(
      await fieldErrorsOf(
        createReservation({ ...stay(['villa-1'], 5, 7), unitIds: [unknownId] }, SYSTEM),
      ),
    ).toEqual({
      unitIds: ['One of the villas chosen no longer exists. Reload the page and choose again.'],
    });
    expect(
      await fieldErrorsOf(
        createReservation(
          { ...stay(['villa-1'], 5, 7), guest: undefined, guestId: unknownId },
          SYSTEM,
        ),
      ),
    ).toEqual({
      guestId: ['That guest no longer exists. Choose another guest or enter the details again.'],
    });
    expect(
      await fieldErrorsOf(
        createReservation({ ...stay(['villa-1'], 5, 7), guest: undefined }, SYSTEM),
      ),
    ).toEqual({ guest: ['Choose an existing guest or enter the details of a new one.'] });
    expect(
      await fieldErrorsOf(
        createReservation({ ...stay(['villa-1'], 5, 7), guestId: unknownId }, SYSTEM),
      ),
    ).toEqual({ guest: ['Give either an existing guest or new guest details, not both.'] });

    expect(await tableCount('reservations')).toBe(0);
    expect(await tableCount('guests')).toBe(0);
  });

  it('keeps an external reference unique within its channel', async () => {
    const first = await createReservation(
      stay(['villa-1'], 5, 7, 1, { channelCode: 'makemytrip', externalReference: 'MMT-0001' }),
      SYSTEM,
    );
    expect(first.externalReference).toBe('MMT-0001');

    const errors = await fieldErrorsOf(
      createReservation(
        stay(['villa-2'], 5, 7, 2, { channelCode: 'makemytrip', externalReference: 'MMT-0001' }),
        SYSTEM,
      ),
    );
    expect(errors.externalReference?.[0]).toContain('MakeMyTrip');
    expect(await tableCount('reservations')).toBe(1);
    expect(await tableCount('guests')).toBe(1);

    // The same text on another channel is a different booking.
    const other = await createReservation(
      stay(['villa-2'], 5, 7, 2, { channelCode: 'airbnb', externalReference: 'MMT-0001' }),
      SYSTEM,
    );
    expect(other.channel.code).toBe('airbnb');
    // Entering a hand-typed OTA booking connects nothing.
    const channels = await db()<{ code: string; connectionStatus: string }[]>`
      select code, connection_status as "connectionStatus"
      from app.channels where kind = 'ota' order by code
    `;
    expect(channels).toEqual([
      { code: 'airbnb', connectionStatus: 'not_connected' },
      { code: 'makemytrip', connectionStatus: 'not_connected' },
    ]);
  });

  it('keeps the source channel record of an imported booking', async () => {
    const payload = {
      confirmationCode: 'TEST-HM-42',
      guests: { adults: 2, children: 0 },
      nights: ['2027-03-01', '2027-03-02'],
      notes: null,
    };
    const imported = await createReservation(
      stay(['villa-1'], 5, 7, 1, {
        channelCode: 'airbnb',
        externalReference: 'TEST-HM-42',
        externalPayload: payload,
      }),
      SYSTEM,
    );
    expect(imported.externalPayload).toEqual(payload);
    expect((await getReservation(imported.id)).externalPayload).toEqual(payload);
    // Lists stay light: the payload is on the detail only.
    expect((await listReservations()).items[0]).not.toHaveProperty('externalPayload');

    const byHand = await createReservation(stay(['villa-2'], 5, 7, 2), SYSTEM);
    expect(byHand.externalPayload).toBeNull();

    // An import finds its booking again by channel and external reference.
    const found = await findReservationByExternalReference('airbnb', ' TEST-HM-42 ');
    expect(found?.id).toBe(imported.id);
    expect(await findReservationByExternalReference('makemytrip', 'TEST-HM-42')).toBeNull();
    expect(await findReservationByExternalReference('airbnb', 'TEST-HM-4')).toBeNull();

    const replaced = await updateReservationDetails(
      imported.id,
      { externalPayload: { confirmationCode: 'TEST-HM-42', status: 'changed' } },
      SYSTEM,
    );
    expect(replaced.externalPayload).toEqual({ confirmationCode: 'TEST-HM-42', status: 'changed' });
    expect(replaced.auditTrail[0]).toMatchObject({
      action: 'reservation.update',
      after: { externalPayload: 'replaced' },
    });
    const cleared = await updateReservationDetails(imported.id, { externalPayload: null }, SYSTEM);
    expect(cleared.externalPayload).toBeNull();
    // Leaving it out changes nothing.
    const untouched = await updateReservationDetails(byHand.id, { adults: 3 }, SYSTEM);
    expect(untouched.externalPayload).toBeNull();

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(
      await fieldErrorsOf(
        createReservation(stay(['villa-3'], 5, 7, 3, { externalPayload: circular }), SYSTEM),
      ),
    ).toHaveProperty('externalPayload');
    expect(
      await fieldErrorsOf(
        createReservation(
          stay(['villa-3'], 5, 7, 3, { externalPayload: { blob: 'x'.repeat(200_001) } }),
          SYSTEM,
        ),
      ),
    ).toHaveProperty('externalPayload');
    expect(await tableCount('reservations')).toBe(2);
  });

  it('refuses an address in place of an ip hash before touching the database', async () => {
    await expect(createReservation(stay(['villa-1'], 5, 7), SYSTEM, '203.0.113.9')).rejects.toThrow(
      TypeError,
    );
    expect(await tableCount('reservations')).toBe(0);
  });
});

describe('setReservationStatus', () => {
  it('walks the happy path and keeps the nights held all the way', async () => {
    const created = await createReservation(
      stay(['villa-1'], 0, 2, 1, { status: 'tentative' }),
      SYSTEM,
    );
    const confirmed = await setReservationStatus(created.id, { status: 'confirmed' }, SYSTEM);
    const checkedIn = await setReservationStatus(created.id, { status: 'checked_in' }, SYSTEM);
    const checkedOut = await setReservationStatus(created.id, { status: 'checked_out' }, SYSTEM);

    expect([confirmed.status, checkedIn.status, checkedOut.status]).toEqual([
      'confirmed',
      'checked_in',
      'checked_out',
    ]);
    expect(checkedOut.allocations.every((allocation) => allocation.isActive)).toBe(true);
    // A finished stay still occupies its nights: nothing can be entered over it.
    await expect(createReservation(stay(['villa-1'], 0, 1, 2), SYSTEM)).rejects.toBeInstanceOf(
      UnitUnavailableError,
    );
    expect(checkedOut.auditTrail.map((entry) => entry.action)).toEqual([
      'reservation.status',
      'reservation.status',
      'reservation.status',
      'reservation.create',
    ]);
  });

  it('allows exactly the moves of the contract and refuses every other one', async () => {
    const reservation = await createReservation(stay(['villa-2'], -1, 2), SYSTEM);
    const allowed: string[] = [];
    const refused: string[] = [];

    for (const from of RESERVATION_STATUSES) {
      for (const to of RESERVATION_STATUSES) {
        if (from === to) continue;
        await forceStatus(reservation.id, from);
        const outcome = await setReservationStatus(
          reservation.id,
          { status: to, reason: 'Testing every move' },
          SYSTEM,
        ).then(
          (detail) => detail,
          (error: unknown) => error,
        );
        if (outcome instanceof InvalidTransitionError) {
          refused.push(`${from}>${to}`);
          expect(outcome.from).toBe(from);
          expect(outcome.to).toBe(to);
          expect(outcome.allowed).toEqual(RESERVATION_TRANSITIONS[from]);
          // A refused move changes nothing.
          expect((await getReservation(reservation.id)).status).toBe(from);
        } else {
          expect((outcome as ReservationDetail).status).toBe(to);
          allowed.push(`${from}>${to}`);
        }
      }
    }

    expect(allowed).toEqual([
      'tentative>confirmed',
      'tentative>cancelled',
      'confirmed>checked_in',
      'confirmed>cancelled',
      'confirmed>no_show',
      'checked_in>checked_out',
    ]);
    expect(refused).toHaveLength(30 - 6);
  });

  it('treats the current status as nothing to do', async () => {
    const reservation = await createReservation(stay(['villa-1'], 3, 5), SYSTEM);
    const again = await setReservationStatus(reservation.id, { status: 'confirmed' }, SYSTEM);
    expect(again.status).toBe('confirmed');
    expect(await auditRows({ action: 'reservation.status' })).toEqual([]);
  });

  it('does not check in or mark a no-show before the stay begins', async () => {
    const reservation = await createReservation(stay(['villa-1'], 3, 5), SYSTEM);

    const early = await caught(
      setReservationStatus(reservation.id, { status: 'checked_in' }, SYSTEM),
    );
    expect(early).toBeInstanceOf(ConflictError);
    expect(early).toMatchObject({ code: 'stay_not_started' });

    const noShow = await caught(
      setReservationStatus(reservation.id, { status: 'no_show' }, SYSTEM),
    );
    expect(noShow).toMatchObject({ kind: 'conflict', code: 'stay_not_started' });
    expect((await getReservation(reservation.id)).status).toBe('confirmed');
  });

  it('releases the nights of a no-show', async () => {
    const reservation = await createReservation(stay(['villa-3'], 0, 3), SYSTEM);
    const noShow = await setReservationStatus(reservation.id, { status: 'no_show' }, SYSTEM);

    expect(noShow.status).toBe('no_show');
    expect(noShow.cancelledAt).toBeNull();
    expect(noShow.allocations.map((allocation) => allocation.isActive)).toEqual([false]);
    // The villa can be given to someone else for those nights.
    const next = await createReservation(stay(['villa-3'], 0, 3, 2), SYSTEM);
    expect(next.status).toBe('confirmed');
    // A no-show cannot be reopened.
    await expect(reopenCancelledReservation(reservation.id, {}, SYSTEM)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
  });

  it('reports an unknown reservation', async () => {
    const error = await caught(
      setReservationStatus('00000000-0000-4000-8000-000000000000', { status: 'confirmed' }, SYSTEM),
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ kind: 'not_found', entity: 'reservation' });
  });
});

describe('cancelling and reopening', () => {
  it('needs a reason to cancel', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 12), SYSTEM);
    expect(
      await fieldErrorsOf(cancelReservation(reservation.id, { reason: '   ' }, SYSTEM)),
    ).toHaveProperty('reason');
    expect(
      await fieldErrorsOf(setReservationStatus(reservation.id, { status: 'cancelled' }, SYSTEM)),
    ).toHaveProperty('reason');
    expect((await getReservation(reservation.id)).status).toBe('confirmed');
  });

  it('releases the nights when a reservation is cancelled and keeps the rows as history', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);
    await expect(createReservation(stay(['villa-1'], 11, 12, 2), SYSTEM)).rejects.toBeInstanceOf(
      UnitUnavailableError,
    );

    const cancelled = await cancelReservation(reservation.id, { reason: 'Guest fell ill' }, SYSTEM);

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    expect(cancelled.cancellationReason).toBe('Guest fell ill');
    expect(cancelled.units.map((unit) => unit.code)).toEqual(['villa-1', 'villa-2']);
    const rows = await allocationRows({ reservationId: reservation.id });
    expect(rows.map((row) => [row.unitCode, row.isActive])).toEqual([
      ['villa-1', false],
      ['villa-2', false],
    ]);

    const next = await createReservation(stay(['villa-1'], 11, 12, 2), SYSTEM);
    expect(next.status).toBe('confirmed');
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('reopens a cancelled reservation when its nights are still free', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);
    await cancelReservation(reservation.id, { reason: 'Change of plans' }, SYSTEM);

    const reopened = await reopenCancelledReservation(reservation.id, {}, SYSTEM);

    expect(reopened.status).toBe('tentative');
    expect(reopened.cancelledAt).toBeNull();
    expect(reopened.cancellationReason).toBeNull();
    expect(reopened.allocations.map((allocation) => allocation.isActive)).toEqual([true, true]);
    await expect(createReservation(stay(['villa-2'], 12, 14, 2), SYSTEM)).rejects.toBeInstanceOf(
      UnitUnavailableError,
    );

    await cancelReservation(reservation.id, { reason: 'Again' }, SYSTEM);
    const confirmed = await reopenCancelledReservation(
      reservation.id,
      { status: 'confirmed' },
      SYSTEM,
    );
    expect(confirmed.status).toBe('confirmed');
  });

  it('fails cleanly when the nights were taken in the meantime', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);
    await cancelReservation(reservation.id, { reason: 'Change of plans' }, SYSTEM);
    const taker = await createReservation(stay(['villa-2'], 12, 14, 2), SYSTEM);
    const auditBefore = (await auditRows()).length;

    const error = await caught(reopenCancelledReservation(reservation.id, {}, SYSTEM));

    expect(error).toBeInstanceOf(UnitUnavailableError);
    const unavailable = error as UnitUnavailableError;
    expect(unavailable.unit?.code).toBe('villa-2');
    expect(unavailable.conflict?.reservation?.reference).toBe(taker.reference);

    // Still cancelled, with the reason, and holding nothing: villa-1 was free
    // but is not taken either.
    const after = await getReservation(reservation.id);
    expect(after.status).toBe('cancelled');
    expect(after.cancelledAt).toBeInstanceOf(Date);
    expect(after.cancellationReason).toBe('Change of plans');
    expect(after.allocations.map((allocation) => allocation.isActive)).toEqual([false, false]);
    expect((await auditRows()).length).toBe(auditBefore);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('fails cleanly when a block now covers one of the nights', async () => {
    const reservation = await createReservation(stay(['villa-4'], 10, 13), SYSTEM);
    await cancelReservation(reservation.id, { reason: 'Change of plans' }, SYSTEM);
    await createBlock(
      { unitIds: [villa('villa-4')], startsOn: day(12), endsOn: day(13), reason: 'Deep clean' },
      SYSTEM,
    );
    const error = await caught(reopenCancelledReservation(reservation.id, {}, SYSTEM));
    expect(error).toBeInstanceOf(UnitUnavailableError);
    expect((error as UnitUnavailableError).conflict).toMatchObject({
      kind: 'block',
      reason: 'Deep clean',
    });
    expect((await getReservation(reservation.id)).status).toBe('cancelled');
  });

  it('does not reopen onto a unit that has gone out of service', async () => {
    const reservation = await createReservation(stay(['villa-5'], 10, 13), SYSTEM);
    await cancelReservation(reservation.id, { reason: 'Change of plans' }, SYSTEM);
    await setUnitStatus(villa('villa-5'), { status: 'out_of_service' }, SYSTEM);

    const error = await caught(reopenCancelledReservation(reservation.id, {}, SYSTEM));
    expect(error).toBeInstanceOf(UnitUnavailableError);
    expect(error).toMatchObject({ reason: 'out_of_service', unit: { code: 'villa-5' } });
    expect((await getReservation(reservation.id)).status).toBe('cancelled');
  });

  it('reopens only what is cancelled', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    const error = await caught(reopenCancelledReservation(reservation.id, {}, SYSTEM));
    expect(error).toBeInstanceOf(InvalidTransitionError);
    expect(error).toMatchObject({ from: 'confirmed', to: 'tentative' });
  });
});

describe('changeReservationDates', () => {
  it('moves the reservation and its allocations together', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);
    const moved = await changeReservationDates(
      reservation.id,
      { checkIn: day(20), checkOut: day(22) },
      SYSTEM,
    );
    expect(moved).toMatchObject({ checkIn: day(20), checkOut: day(22), nights: 2 });
    expect(
      moved.allocations.map((allocation) => [
        allocation.id,
        allocation.startsOn,
        allocation.endsOn,
      ]),
    ).toEqual(reservation.allocations.map((allocation) => [allocation.id, day(20), day(22)]));
    // The old nights are free again.
    await createReservation(stay(['villa-1'], 10, 13, 2), SYSTEM);
  });

  it('may overlap its own current nights', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    const shifted = await changeReservationDates(
      reservation.id,
      { checkIn: day(11), checkOut: day(15) },
      SYSTEM,
    );
    expect(shifted).toMatchObject({ checkIn: day(11), checkOut: day(15) });
    const extended = await changeReservationDates(
      reservation.id,
      { checkIn: day(9), checkOut: day(16) },
      SYSTEM,
    );
    expect(extended.nights).toBe(7);
  });

  it('leaves the reservation untouched when the new dates collide', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);
    const neighbour = await createReservation(stay(['villa-2'], 13, 16, 2), SYSTEM);
    const before = await getReservation(reservation.id);
    const allocationsBefore = await allocationRows();
    const auditBefore = (await auditRows()).length;

    const error = await caught(
      changeReservationDates(reservation.id, { checkIn: day(11), checkOut: day(14) }, SYSTEM),
    );

    expect(error).toBeInstanceOf(UnitUnavailableError);
    const unavailable = error as UnitUnavailableError;
    expect(unavailable.unit?.code).toBe('villa-2');
    expect(unavailable.requested).toEqual({ startsOn: day(11), endsOn: day(14) });
    expect(unavailable.conflict?.reservation?.reference).toBe(neighbour.reference);

    // Same dates, same allocations (villa-1 was free for the new dates and
    // still did not move), same updated_at, no audit entry.
    expect(await getReservation(reservation.id)).toEqual(before);
    expect(await allocationRows()).toEqual(allocationsBefore);
    expect((await auditRows()).length).toBe(auditBefore);
  });

  it('allows a move that ends on the day the next stay begins', async () => {
    const reservation = await createReservation(stay(['villa-3'], 10, 12), SYSTEM);
    await createReservation(stay(['villa-3'], 14, 16, 2), SYSTEM);
    const moved = await changeReservationDates(
      reservation.id,
      { checkIn: day(10), checkOut: day(14) },
      SYSTEM,
    );
    expect(moved.checkOut).toBe(day(14));
  });

  it('validates the new dates', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    expect(
      await fieldErrorsOf(
        changeReservationDates(reservation.id, { checkIn: day(12), checkOut: day(12) }, SYSTEM),
      ),
    ).toEqual({ checkOut: ['Check-out must be after check-in.'] });
    expect(
      await fieldErrorsOf(
        changeReservationDates(reservation.id, { checkIn: 'soon', checkOut: day(12) }, SYSTEM),
      ),
    ).toHaveProperty('checkIn');
  });

  it('is refused once the stay is over or cancelled', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    await cancelReservation(reservation.id, { reason: 'Change of plans' }, SYSTEM);
    const error = await caught(
      changeReservationDates(reservation.id, { checkIn: day(20), checkOut: day(22) }, SYSTEM),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: 'reservation_not_editable' });

    const finished = await createReservation(stay(['villa-2'], -3, -1), SYSTEM);
    await setReservationStatus(finished.id, { status: 'checked_in' }, SYSTEM);
    await setReservationStatus(finished.id, { status: 'checked_out' }, SYSTEM);
    await expect(
      changeReservationDates(finished.id, { checkIn: day(-3), checkOut: day(0) }, SYSTEM),
    ).rejects.toMatchObject({ code: 'reservation_not_editable' });
  });

  it('lets a stay on an out-of-service unit be shortened but not extended', async () => {
    const reservation = await createReservation(stay(['villa-5'], 10, 14), SYSTEM);
    await setUnitStatus(
      villa('villa-5'),
      { status: 'out_of_service', allowExistingAllocations: true },
      SYSTEM,
    );

    const shorter = await changeReservationDates(
      reservation.id,
      { checkIn: day(11), checkOut: day(13) },
      SYSTEM,
    );
    expect(shorter.nights).toBe(2);

    const error = await caught(
      changeReservationDates(reservation.id, { checkIn: day(11), checkOut: day(15) }, SYSTEM),
    );
    expect(error).toMatchObject({ kind: 'unit_unavailable', reason: 'out_of_service' });
    expect(await getReservation(reservation.id)).toMatchObject({
      checkIn: day(11),
      checkOut: day(13),
    });
  });
});

describe('changeReservationUnits', () => {
  it('swaps, adds and removes units for the same dates', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);

    const swapped = await changeReservationUnits(
      reservation.id,
      { unitIds: [villa('villa-2'), villa('villa-3')] },
      SYSTEM,
    );
    expect(swapped.units.map((unit) => unit.code)).toEqual(['villa-2', 'villa-3']);

    const grown = await changeReservationUnits(
      reservation.id,
      { unitIds: [villa('villa-2'), villa('villa-3'), villa('villa-4')] },
      SYSTEM,
    );
    expect(grown.units.map((unit) => unit.code)).toEqual(['villa-2', 'villa-3', 'villa-4']);

    const shrunk = await changeReservationUnits(
      reservation.id,
      { unitIds: [villa('villa-4')] },
      SYSTEM,
    );
    expect(shrunk.units.map((unit) => unit.code)).toEqual(['villa-4']);
    expect(shrunk.allocations).toHaveLength(1);
    expect(shrunk.allocations[0]).toMatchObject({
      startsOn: day(10),
      endsOn: day(13),
      isActive: true,
    });

    // Released units are free again.
    await createReservation(stay(['villa-1', 'villa-2', 'villa-3'], 10, 13, 2), SYSTEM);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('changes nothing when one of the new units is taken', async () => {
    const reservation = await createReservation(stay(['villa-1', 'villa-2'], 10, 13), SYSTEM);
    const other = await createReservation(stay(['villa-4'], 12, 15, 2), SYSTEM);
    const before = await getReservation(reservation.id);

    const error = await caught(
      changeReservationUnits(
        reservation.id,
        { unitIds: [villa('villa-3'), villa('villa-4')] },
        SYSTEM,
      ),
    );

    expect(error).toBeInstanceOf(UnitUnavailableError);
    expect((error as UnitUnavailableError).unit?.code).toBe('villa-4');
    expect((error as UnitUnavailableError).conflict?.reservation?.reference).toBe(other.reference);
    // villa-1 and villa-2 are still held, villa-3 was not taken.
    expect(await getReservation(reservation.id)).toEqual(before);
    const held = (await allocationRows({ reservationId: reservation.id })).map(
      (row) => row.unitCode,
    );
    expect(held).toEqual(['villa-1', 'villa-2']);
  });

  it('does not add an out-of-service unit, but keeps one the stay already holds', async () => {
    const reservation = await createReservation(stay(['villa-4', 'villa-5'], 10, 13), SYSTEM);
    await setUnitStatus(
      villa('villa-5'),
      { status: 'out_of_service', allowExistingAllocations: true },
      SYSTEM,
    );
    await setUnitStatus(villa('villa-3'), { status: 'out_of_service' }, SYSTEM);

    await expect(
      changeReservationUnits(
        reservation.id,
        { unitIds: [villa('villa-5'), villa('villa-3')] },
        SYSTEM,
      ),
    ).rejects.toMatchObject({ reason: 'out_of_service', unit: { code: 'villa-3' } });

    const kept = await changeReservationUnits(
      reservation.id,
      { unitIds: [villa('villa-5'), villa('villa-1')] },
      SYSTEM,
    );
    expect(kept.units.map((unit) => unit.code)).toEqual(['villa-1', 'villa-5']);
  });

  it('validates the list of units', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    expect(
      await fieldErrorsOf(changeReservationUnits(reservation.id, { unitIds: [] }, SYSTEM)),
    ).toEqual({ unitIds: ['Choose at least one villa.'] });
  });
});

describe('payment record and other details', () => {
  it('records the quoted total and payment status without collecting anything', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    const quoted = await recordReservationPayment(
      reservation.id,
      { quotedTotalMinor: 1_200_000, paymentStatus: 'pending' },
      SYSTEM,
    );
    expect(quoted).toMatchObject({ quotedTotalMinor: 1_200_000, paymentStatus: 'pending' });

    const paid = await recordReservationPayment(reservation.id, { paymentStatus: 'paid' }, SYSTEM);
    expect(paid).toMatchObject({ quotedTotalMinor: 1_200_000, paymentStatus: 'paid' });

    // A refund is recorded after a cancellation.
    await cancelReservation(reservation.id, { reason: 'Guest cancelled' }, SYSTEM);
    const refunded = await recordReservationPayment(
      reservation.id,
      { paymentStatus: 'refunded', quotedTotalMinor: null },
      SYSTEM,
    );
    expect(refunded).toMatchObject({ quotedTotalMinor: null, paymentStatus: 'refunded' });

    expect(
      await fieldErrorsOf(
        recordReservationPayment(reservation.id, { quotedTotalMinor: 12.5 }, SYSTEM),
      ),
    ).toHaveProperty('quotedTotalMinor');
    expect(
      await fieldErrorsOf(
        recordReservationPayment(reservation.id, { paymentStatus: 'free' as never }, SYSTEM),
      ),
    ).toHaveProperty('paymentStatus');
  });

  it('updates guests, notes, channel and external reference', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    const updated = await updateReservationDetails(
      reservation.id,
      {
        adults: 3,
        children: 1,
        notes: 'Vegetarian meals',
        channelCode: 'airbnb',
        externalReference: 'HM-TEST-1',
      },
      SYSTEM,
    );
    expect(updated).toMatchObject({
      adults: 3,
      children: 1,
      notes: 'Vegetarian meals',
      externalReference: 'HM-TEST-1',
      channel: { code: 'airbnb' },
    });

    const cleared = await updateReservationDetails(reservation.id, { notes: '' }, SYSTEM);
    expect(cleared.notes).toBeNull();
    expect(cleared.adults).toBe(3);

    const other = await createReservation(
      stay(['villa-2'], 10, 13, 2, { channelCode: 'airbnb' }),
      SYSTEM,
    );
    expect(
      await fieldErrorsOf(
        updateReservationDetails(other.id, { externalReference: 'HM-TEST-1' }, SYSTEM),
      ),
    ).toHaveProperty('externalReference');
    expect((await getReservation(other.id)).externalReference).toBeNull();
  });
});

describe('reading reservations', () => {
  async function seedList() {
    const a = await createReservation(stay(['villa-1'], 0, 2, 1, { channelCode: 'phone' }), SYSTEM);
    const b = await createReservation(
      stay(['villa-2'], 2, 5, 2, { channelCode: 'whatsapp', status: 'tentative' }),
      SYSTEM,
    );
    const c = await createReservation(
      stay(['villa-3', 'villa-4'], 10, 12, 3, { channelCode: 'direct_website' }),
      SYSTEM,
    );
    const d = await createReservation(stay(['villa-1'], -3, 0, 4), SYSTEM);
    await setReservationStatus(d.id, { status: 'checked_in' }, SYSTEM);
    await cancelReservation(c.id, { reason: 'Rain' }, SYSTEM);
    return { a, b, c, d };
  }

  it('filters by status, dates, channel and unit', async () => {
    const { a, b, c, d } = await seedList();

    const all = await listReservations();
    expect(all.total).toBe(4);
    expect(all.items.map((item) => item.reference)).toEqual([
      d.reference,
      a.reference,
      b.reference,
      c.reference,
    ]);
    expect(all.items[3]?.units.map((unit) => unit.code)).toEqual(['villa-3', 'villa-4']);
    expect(all.items[0]?.guest.fullName).toBe('Test Guest Four');

    expect((await listReservations({ status: [] })).total).toBe(4);

    const tentative = await listReservations({ status: 'tentative' });
    expect(tentative.items.map((item) => item.reference)).toEqual([b.reference]);

    const several = await listReservations({ status: ['cancelled', 'checked_in'] });
    expect(several.items.map((item) => item.reference)).toEqual([d.reference, c.reference]);

    // Stays that hold a night in [today, today + 3): d ended this morning.
    const window = await listReservations({ from: day(0), to: day(3) });
    expect(window.items.map((item) => item.reference)).toEqual([a.reference, b.reference]);
    const fromOnly = await listReservations({ from: day(4) });
    expect(fromOnly.items.map((item) => item.reference)).toEqual([b.reference, c.reference]);
    const toOnly = await listReservations({ to: day(0) });
    expect(toOnly.items.map((item) => item.reference)).toEqual([d.reference]);

    const whatsapp = await listReservations({ channelCode: 'whatsapp' });
    expect(whatsapp.items.map((item) => item.reference)).toEqual([b.reference]);

    const villaOne = await listReservations({ unitId: villa('villa-1'), order: 'check_in_desc' });
    expect(villaOne.items.map((item) => item.reference)).toEqual([a.reference, d.reference]);

    const byGuest = await listReservations({ guestId: c.guest.id });
    expect(byGuest.items.map((item) => item.reference)).toEqual([c.reference]);

    await expect(listReservations({ status: 'pending' as never })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('searches by reference, guest name, email and phone', async () => {
    const { a, b, c } = await seedList();

    const byReference = await listReservations({ search: a.reference.toLowerCase() });
    expect(byReference.items.map((item) => item.reference)).toEqual([a.reference]);

    // Typed without the hyphen, or with a space, it is still that reference.
    for (const typed of [
      a.reference.replace('-', ''),
      a.reference.replace('-', ' ').toLowerCase(),
    ]) {
      const found = await listReservations({ search: typed });
      expect(
        found.items.map((item) => item.reference),
        typed,
      ).toEqual([a.reference]);
    }

    const byName = await listReservations({ search: 'guest two' });
    expect(byName.items.map((item) => item.reference)).toEqual([b.reference]);

    const byEmail = await listReservations({ search: 'test.guest.three@' });
    expect(byEmail.items.map((item) => item.reference)).toEqual([c.reference]);

    // Digits match however the number was typed.
    const byPhone = await listReservations({ search: '0000000002' });
    expect(byPhone.items.map((item) => item.reference)).toEqual([b.reference]);

    // LIKE wildcards in the search text are plain characters.
    expect((await listReservations({ search: '%' })).total).toBe(0);
    expect((await listReservations({ search: '_' })).total).toBe(0);
    expect((await listReservations({ search: '  ' })).total).toBe(4);
  });

  it('pages through the list with a stable total', async () => {
    await seedList();
    const first = await listReservations({ page: 1, pageSize: 3 });
    const second = await listReservations({ page: 2, pageSize: 3 });
    const beyond = await listReservations({ page: 9, pageSize: 3 });
    expect([first.items.length, second.items.length, beyond.items.length]).toEqual([3, 1, 0]);
    expect([first.total, second.total, beyond.total]).toEqual([4, 4, 4]);
    expect(first.pageCount).toBe(2);
    const references = [...first.items, ...second.items].map((item) => item.reference);
    expect(new Set(references).size).toBe(4);
  });

  it('lists arrivals and departures for a day', async () => {
    const { a, b, c, d } = await seedList();

    expect((await listArrivals(day(0))).map((item) => item.reference)).toEqual([a.reference]);
    expect((await listDepartures(day(0))).map((item) => item.reference)).toEqual([d.reference]);
    expect((await listArrivals(day(2))).map((item) => item.reference)).toEqual([b.reference]);
    expect((await listDepartures(day(2))).map((item) => item.reference)).toEqual([a.reference]);
    // A cancelled stay is neither an arrival nor a departure.
    expect(await listArrivals(day(10))).toEqual([]);
    expect(await listDepartures(day(12))).toEqual([]);
    expect(c.status).toBe('confirmed');
    await expect(listArrivals('tomorrow')).rejects.toBeInstanceOf(ValidationError);
  });

  it('finds a reservation by its reference however it is typed', async () => {
    const reservation = await createReservation(stay(['villa-1'], 10, 13), SYSTEM);
    const typed = reservation.reference.toLowerCase().replace('-', ' ');
    expect((await getReservationByReference(typed)).id).toBe(reservation.id);
    await expect(getReservationByReference('SR-222222')).rejects.toBeInstanceOf(NotFoundError);
    await expect(getReservationByReference('nonsense')).rejects.toBeInstanceOf(NotFoundError);
    await expect(getReservation('not-an-id')).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('composing inside a caller transaction', () => {
  it('commits or rolls back together with the caller work', async () => {
    const error = await caught(
      withTransaction(async (tx) => {
        await createReservationInTx(tx, stay(['villa-1'], 10, 13), SYSTEM);
        throw new Error('The caller changed its mind.');
      }),
    );
    expect((error as Error).message).toBe('The caller changed its mind.');
    expect(await tableCount('reservations')).toBe(0);
    expect(await tableCount('stay_allocations')).toBe(0);
    expect(await tableCount('guests')).toBe(0);
    expect(await auditRows()).toEqual([]);

    const reference = await withTransaction(async (tx) => {
      const reservation = await createReservationInTx(tx, stay(['villa-1'], 10, 13), SYSTEM);
      await tx`
        update app.reservations set notes = 'Written by the caller' where id = ${reservation.id}
      `;
      return reservation.reference;
    });
    expect((await getReservationByReference(reference)).notes).toBe('Written by the caller');
  });

  it('leaves the caller transaction usable after a refused booking', async () => {
    await createReservation(stay(['villa-1'], 10, 13), SYSTEM);

    const outcome = await withTransaction(async (tx) => {
      const refused = await createReservationInTx(tx, stay(['villa-1'], 11, 12, 2), SYSTEM).then(
        () => null,
        (reason: unknown) => reason,
      );
      // The same transaction carries on: book another villa instead.
      const fallback = await createReservationInTx(tx, stay(['villa-2'], 11, 12, 2), SYSTEM);
      return { refused, fallback };
    });

    expect(outcome.refused).toBeInstanceOf(UnitUnavailableError);
    expect(outcome.fallback.units.map((unit) => unit.code)).toEqual(['villa-2']);
    expect(await tableCount('reservations')).toBe(2);
    expect(await countDoubleBookedNights()).toBe(0);
  });
});
