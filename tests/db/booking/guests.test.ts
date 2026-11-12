import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelReservation,
  createEnquiry,
  createReservation,
  findOrCreateGuest,
  getGuest,
  getGuestHistory,
  listGuests,
  NotFoundError,
  updateGuest,
  ValidationError,
  type GuestInput,
} from '@/lib/booking';
import {
  auditRows,
  closeDb,
  day,
  resetBookingData,
  SYSTEM,
  tableCount,
  testGuest,
  villaIds,
  VISITOR,
} from './helpers';

let villas: Record<string, string>;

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

describe('recognising a returning guest (owner entering a booking)', () => {
  it('creates a guest once and finds it again by phone, however the number is typed', async () => {
    const first = await findOrCreateGuest(
      { fullName: 'Test Guest One', phone: '98765 00001', email: 'Test.Guest.One@Example.com' },
      SYSTEM,
    );
    expect(first).toMatchObject({ created: true, matchedOn: null, filled: [] });
    expect(first.guest).toMatchObject({
      fullName: 'Test Guest One',
      phone: '98765 00001',
      phoneNormalised: '+919876500001',
      email: 'Test.Guest.One@Example.com',
      emailNormalised: 'test.guest.one@example.com',
      country: null,
      notes: null,
    });

    const spellings = [
      '9876500001',
      '09876500001',
      '+91 98765 00001',
      '+91-98765-00001',
      '(+91) 98765 00001',
      '0091 98765 00001',
      '91 98765 00001',
    ];
    for (const phone of spellings) {
      const again = await findOrCreateGuest({ fullName: 'T. G. One', phone }, SYSTEM);
      expect(again.created, phone).toBe(false);
      expect(again.matchedOn, phone).toBe('phone');
      expect(again.guest.id, phone).toBe(first.guest.id);
    }
    expect(await tableCount('guests')).toBe(1);
    // The name and the number as first given are kept.
    expect(await getGuest(first.guest.id)).toMatchObject({
      fullName: 'Test Guest One',
      phone: '98765 00001',
    });
  });

  it('finds a guest by email in any letter case', async () => {
    const first = await findOrCreateGuest(
      { fullName: 'Test Guest Two', email: 'test.guest.two@example.com' },
      SYSTEM,
    );
    const again = await findOrCreateGuest(
      { fullName: 'Test Guest Two', email: '  TEST.GUEST.TWO@EXAMPLE.COM ' },
      SYSTEM,
    );
    expect(again).toMatchObject({ created: false, matchedOn: 'email' });
    expect(again.guest.id).toBe(first.guest.id);
  });

  it('fills in what the record lacks and never overwrites what it has', async () => {
    const first = await findOrCreateGuest(
      { fullName: 'Test Guest Three', phone: '+91 00000 00003' },
      SYSTEM,
    );
    const filled = await findOrCreateGuest(
      {
        fullName: 'Test Guest Three',
        phone: '+91 00000 00003',
        email: 'test.guest.three@example.com',
        country: 'India',
      },
      SYSTEM,
    );
    expect(filled).toMatchObject({
      created: false,
      matchedOn: 'phone',
      filled: ['email', 'country'],
    });
    expect(filled.guest).toMatchObject({
      id: first.guest.id,
      email: 'test.guest.three@example.com',
      emailNormalised: 'test.guest.three@example.com',
      country: 'India',
    });

    // A different email for the same phone: same guest, stored email kept.
    const other = await findOrCreateGuest(
      { fullName: 'Test Guest Three', phone: '+91-0000000003', email: 'other@example.com' },
      SYSTEM,
    );
    expect(other).toMatchObject({ created: false, matchedOn: 'phone', filled: [] });
    expect(other.guest.email).toBe('test.guest.three@example.com');
    expect(await tableCount('guests')).toBe(1);
  });

  it('prefers the record that matches both phone and email', async () => {
    const phoneOnly = await findOrCreateGuest(
      { fullName: 'Test Guest Four', phone: '+91 00000 00004' },
      VISITOR,
    );
    const both = await findOrCreateGuest(testGuest(4), VISITOR);
    expect(both.created).toBe(true);

    const found = await findOrCreateGuest(testGuest(4), SYSTEM);
    expect(found).toMatchObject({ created: false, matchedOn: 'both' });
    expect(found.guest.id).toBe(both.guest.id);
    expect(found.guest.id).not.toBe(phoneOnly.guest.id);
  });

  it('keeps two people apart when nothing they gave matches', async () => {
    const one = await findOrCreateGuest(testGuest(1), SYSTEM);
    const two = await findOrCreateGuest(testGuest(2), SYSTEM);
    // The same name is not an identity.
    const namesake = await findOrCreateGuest(
      { fullName: 'Test Guest One', phone: '+91 00000 00009' },
      SYSTEM,
    );
    expect(new Set([one.guest.id, two.guest.id, namesake.guest.id]).size).toBe(3);
  });

  it('matches landlines and foreign numbers typed the same way', async () => {
    // A landline with its STD code, with and without the trunk zero.
    const landline = await findOrCreateGuest(
      { fullName: 'Test Guest Five', phone: '08262 000 005' },
      SYSTEM,
    );
    expect(landline.guest.phoneNormalised).toBe('+918262000005');
    for (const phone of ['(08262) 000005', '8262-000005', '+91 8262 000005']) {
      const again = await findOrCreateGuest({ fullName: 'Test Guest Five', phone }, SYSTEM);
      expect(again.guest.id, phone).toBe(landline.guest.id);
    }

    // A short local number is matched on its digits.
    const local = await findOrCreateGuest(
      { fullName: 'Test Guest Seven', phone: '000 0007' },
      SYSTEM,
    );
    expect(local.guest.phoneNormalised).toBe('0000007');
    expect(
      (await findOrCreateGuest({ fullName: 'Test Guest Seven', phone: '0000007' }, SYSTEM)).guest
        .id,
    ).toBe(local.guest.id);

    const foreign = await findOrCreateGuest(
      { fullName: 'Test Guest Six', phone: '+44 20 7946 0000' },
      SYSTEM,
    );
    expect(foreign.guest.phoneNormalised).toBe('+442079460000');
  });
});

describe('recognising a returning guest (website visitor)', () => {
  it('reuses a record only when it holds exactly what the visitor gave', async () => {
    const first = await findOrCreateGuest(testGuest(1), VISITOR);
    const same = await findOrCreateGuest(
      { fullName: 'T. G. One', phone: '0091-00000-00001', email: 'TEST.GUEST.ONE@example.com' },
      VISITOR,
    );
    expect(first.created).toBe(true);
    expect(same).toMatchObject({ created: false, matchedOn: 'both', filled: [] });
    expect(same.guest.id).toBe(first.guest.id);

    // Knowing only the phone number, or only the email address, of a guest on
    // file does not get an enquiry attached to that guest's record.
    const phoneOnly = await findOrCreateGuest(
      { fullName: 'Test Guest One', phone: '+91 00000 00001' },
      VISITOR,
    );
    const emailOnly = await findOrCreateGuest(
      { fullName: 'Test Guest One', email: 'test.guest.one@example.com' },
      VISITOR,
    );
    expect(phoneOnly.created).toBe(true);
    expect(emailOnly.created).toBe(true);
    expect(phoneOnly.guest).toMatchObject({ email: null, phone: '+91 00000 00001' });
    expect(emailOnly.guest).toMatchObject({ email: 'test.guest.one@example.com', phone: null });

    // The same partial details again find the record that holds just those.
    const phoneAgain = await findOrCreateGuest(
      { fullName: 'Test Guest One', phone: '+91-00000-00001' },
      VISITOR,
    );
    expect(phoneAgain).toMatchObject({ created: false, matchedOn: 'phone' });
    expect(phoneAgain.guest.id).toBe(phoneOnly.guest.id);
    expect(await tableCount('guests')).toBe(3);
    expect(await getGuest(first.guest.id)).toEqual(first.guest);
  });

  it('never lets a visitor attach new contact details to somebody else’s record', async () => {
    const owner = await findOrCreateGuest(
      { fullName: 'Test Guest Two', phone: '+91 00000 00002' },
      SYSTEM,
    );

    // Someone who knows the phone number sends an enquiry with their own email.
    const stranger = await findOrCreateGuest(
      { fullName: 'Test Guest Two', phone: '+91 00000 00002', email: 'stranger@example.com' },
      VISITOR,
    );

    expect(stranger.created).toBe(true);
    expect(stranger.guest.id).not.toBe(owner.guest.id);
    // The existing record is exactly as it was.
    expect(await getGuest(owner.guest.id)).toEqual(owner.guest);
    expect(await auditRows({ entityType: 'guest', entityId: owner.guest.id })).toHaveLength(1);
  });

  it('creates a new record when the visitor’s email differs from the one on file', async () => {
    const onFile = await findOrCreateGuest(testGuest(3), SYSTEM);
    const visitor = await findOrCreateGuest(
      { ...testGuest(3), email: 'someone.else@example.com' },
      VISITOR,
    );
    expect(visitor.created).toBe(true);
    expect((await getGuest(onFile.guest.id)).email).toBe('test.guest.three@example.com');
  });

  it('can be told to merge, and the owner’s lookups can be told to be exact', async () => {
    const onFile = await findOrCreateGuest(
      { fullName: 'Test Guest Four', phone: '+91 00000 00004' },
      SYSTEM,
    );
    const exact = await findOrCreateGuest(testGuest(4), SYSTEM, null, { match: 'exact' });
    expect(exact.created).toBe(true);
    const merged = await findOrCreateGuest(
      { fullName: 'Test Guest Four', phone: '+91 00000 00004', country: 'India' },
      VISITOR,
      null,
      { match: 'merge' },
    );
    expect(merged).toMatchObject({ created: false, filled: ['country'] });
    expect(merged.guest.id).toBe(onFile.guest.id);
  });

  it('attaches enquiries and reservations of one person to one guest', async () => {
    const enquiry = await createEnquiry(
      { guest: testGuest(5), checkIn: day(5), checkOut: day(7), adults: 2, consent: true },
      VISITOR,
    );
    const second = await createEnquiry(
      { guest: testGuest(5), checkIn: day(15), checkOut: day(17), adults: 2, consent: true },
      VISITOR,
    );
    const reservation = await createReservation(
      {
        guest: testGuest(5),
        unitIds: [villas['villa-1'] ?? ''],
        checkIn: day(5),
        checkOut: day(7),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    expect(second.guest.id).toBe(enquiry.guest.id);
    expect(reservation.guest.id).toBe(enquiry.guest.id);
    expect(await tableCount('guests')).toBe(1);
  });
});

describe('validating guest details', () => {
  it('returns a message per field', async () => {
    expect(await fieldErrorsOf(findOrCreateGuest({ fullName: '', phone: '123' }, SYSTEM))).toEqual({
      fullName: ['Enter a name.'],
      phone: ['Enter a phone number with its STD or country code, for example +91 98765 43210.'],
    });
    expect(await fieldErrorsOf(findOrCreateGuest({ fullName: 'Test Guest One' }, SYSTEM))).toEqual({
      phone: ['Give a phone number or an email address: at least one is needed to reply.'],
    });
    expect(
      await fieldErrorsOf(
        findOrCreateGuest({ fullName: 'Test Guest One', email: 'a@b', phone: null }, SYSTEM),
      ),
    ).toEqual({ email: ['Enter an email address like name@example.com.'] });
    expect(
      await fieldErrorsOf(
        findOrCreateGuest({ fullName: 'x'.repeat(121), phone: '+91 00000 00001 ext. 5' }, SYSTEM),
      ),
    ).toHaveProperty('fullName');
    expect(await tableCount('guests')).toBe(0);
  });
});

describe('updateGuest', () => {
  it('changes only what is given and keeps the normal forms in step', async () => {
    const { guest } = await findOrCreateGuest(testGuest(1), SYSTEM);

    const renamed = await updateGuest(guest.id, { fullName: 'Test Guest One Senior' }, SYSTEM);
    expect(renamed).toMatchObject({
      fullName: 'Test Guest One Senior',
      email: guest.email,
      phone: guest.phone,
    });

    const moved = await updateGuest(
      guest.id,
      {
        phone: '98765 00011',
        email: 'New.Address@Example.com',
        country: 'India',
        notes: 'Likes tea',
      },
      SYSTEM,
    );
    expect(moved).toMatchObject({
      phone: '98765 00011',
      phoneNormalised: '+919876500011',
      email: 'New.Address@Example.com',
      emailNormalised: 'new.address@example.com',
      country: 'India',
      notes: 'Likes tea',
    });

    // The guest is now found by the new number and no longer by the old one.
    expect(
      (await findOrCreateGuest({ fullName: 'X Y', phone: '9876500011' }, SYSTEM)).guest.id,
    ).toBe(guest.id);
    expect(
      (await findOrCreateGuest({ fullName: 'X Y', phone: '+91 00000 00001' }, SYSTEM)).created,
    ).toBe(true);

    const cleared = await updateGuest(guest.id, { email: null, notes: '' }, SYSTEM);
    expect(cleared).toMatchObject({ email: null, emailNormalised: null, notes: null });
    expect(cleared.phone).toBe('98765 00011');
  });

  it('refuses to leave a guest without any contact detail', async () => {
    const { guest } = await findOrCreateGuest(
      { fullName: 'Test Guest Two', phone: '+91 00000 00002' },
      SYSTEM,
    );
    expect(await fieldErrorsOf(updateGuest(guest.id, { phone: null }, SYSTEM))).toHaveProperty(
      'phone',
    );
    expect(await fieldErrorsOf(updateGuest(guest.id, { email: 'nope' }, SYSTEM))).toHaveProperty(
      'email',
    );
    expect(await getGuest(guest.id)).toEqual(guest);
  });

  it('does nothing when nothing changes, and reports an unknown guest', async () => {
    const { guest } = await findOrCreateGuest(testGuest(3), SYSTEM);
    const same = await updateGuest(
      guest.id,
      { fullName: guest.fullName, phone: guest.phone },
      SYSTEM,
    );
    expect(same).toEqual(guest);
    expect(await auditRows({ action: 'guest.update' })).toEqual([]);
    await expect(
      updateGuest('00000000-0000-4000-8000-000000000000', { fullName: 'No One' }, SYSTEM),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('listGuests and getGuestHistory', () => {
  async function people() {
    const inputs: GuestInput[] = [
      testGuest(1),
      testGuest(2),
      { fullName: 'test guest three', email: 'three@example.com' },
      { fullName: 'Another Person', phone: '+91 00000 00044' },
    ];
    const guests = [];
    for (const input of inputs) guests.push((await findOrCreateGuest(input, SYSTEM)).guest);
    return guests;
  }

  it('lists guests by name with their counts, and searches', async () => {
    const [one, two, three, another] = await people();
    if (!one || !two || !three || !another) throw new Error('Guests were not created.');
    const first = await createReservation(
      {
        guestId: one.id,
        unitIds: [villas['villa-1'] ?? ''],
        checkIn: day(3),
        checkOut: day(5),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    const later = await createReservation(
      {
        guestId: one.id,
        unitIds: [villas['villa-2'] ?? ''],
        checkIn: day(20),
        checkOut: day(22),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    await cancelReservation(later.id, { reason: 'Changed plans' }, SYSTEM);
    await createEnquiry(
      { guest: testGuest(1), checkIn: day(40), checkOut: day(42), adults: 2, consent: true },
      VISITOR,
    );

    const all = await listGuests();
    expect(all.total).toBe(4);
    expect(all.items.map((guest) => guest.fullName)).toEqual([
      'Another Person',
      'Test Guest One',
      'test guest three',
      'Test Guest Two',
    ]);
    expect(all.items[1]).toMatchObject({
      id: one.id,
      enquiryCount: 1,
      reservationCount: 2,
      // The cancelled stay does not count as the latest stay.
      lastStayCheckIn: first.checkIn,
    });
    expect(all.items[0]).toMatchObject({
      enquiryCount: 0,
      reservationCount: 0,
      lastStayCheckIn: null,
    });

    const names = async (search: string) =>
      (await listGuests({ search })).items.map((guest) => guest.fullName);
    expect(await names('GUEST T')).toEqual(['test guest three', 'Test Guest Two']);
    expect(await names('three@')).toEqual(['test guest three']);
    expect(await names('00000 00044')).toEqual(['Another Person']);
    expect(await names('0000000002')).toEqual(['Test Guest Two']);
    expect(await names('nobody')).toEqual([]);
    expect(await names('%')).toEqual([]);

    const page = await listGuests({ page: 2, pageSize: 3 });
    expect(page.items.map((guest) => guest.fullName)).toEqual(['Test Guest Two']);
    expect(page).toMatchObject({ total: 4, pageCount: 2 });
    expect((await listGuests({ page: 3, pageSize: 3 })).total).toBe(4);
  });

  it('gives a guest history: enquiries and reservations', async () => {
    const [one, two] = await people();
    if (!one || !two) throw new Error('Guests were not created.');
    const enquiry = await createEnquiry(
      { guest: testGuest(1), checkIn: day(40), checkOut: day(42), adults: 2, consent: true },
      VISITOR,
    );
    const early = await createReservation(
      {
        guestId: one.id,
        unitIds: [villas['villa-1'] ?? ''],
        checkIn: day(3),
        checkOut: day(5),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    const late = await createReservation(
      {
        guestId: one.id,
        unitIds: [villas['villa-1'] ?? '', villas['villa-2'] ?? ''],
        checkIn: day(20),
        checkOut: day(22),
        adults: 4,
        channelCode: 'whatsapp',
      },
      SYSTEM,
    );

    const history = await getGuestHistory(one.id);
    expect(history.guest.id).toBe(one.id);
    expect(history.enquiries.map((item) => item.reference)).toEqual([enquiry.reference]);
    expect(history.reservations.map((item) => item.reference)).toEqual([
      late.reference,
      early.reference,
    ]);
    expect(history.reservations[0]?.units.map((unit) => unit.code)).toEqual(['villa-1', 'villa-2']);

    const empty = await getGuestHistory(two.id);
    expect(empty.enquiries).toEqual([]);
    expect(empty.reservations).toEqual([]);
    await expect(getGuestHistory('00000000-0000-4000-8000-000000000000')).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
