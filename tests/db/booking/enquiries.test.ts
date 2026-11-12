import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/lib/audit';
import {
  addEnquiryNote,
  cancelReservation,
  convertEnquiryToReservation,
  countEnquiriesByStatus,
  createEnquiry,
  createEnquiryInTx,
  createReservation,
  createRoomType,
  createUnit,
  ENQUIRY_STATUSES,
  ENQUIRY_TRANSITIONS,
  getEnquiry,
  getEnquiryByReference,
  getReservation,
  InvalidTransitionError,
  isReference,
  listEnquiries,
  listRoomTypes,
  NotFoundError,
  setEnquiryStatus,
  setUnitStatus,
  UnitUnavailableError,
  updatePropertySettings,
  ValidationError,
  withTransaction,
  type CreateEnquiryInput,
  type EnquiryStatus,
} from '@/lib/booking';
import { db } from '@/lib/db';
import {
  allocationRows,
  auditRows,
  closeDb,
  day,
  ensureAdmin,
  IP_HASH,
  removeAdmin,
  resetBookingData,
  SYSTEM,
  tableCount,
  testGuest,
  villaIds,
  VISITOR,
} from './helpers';

let villas: Record<string, string>;
let admin: Actor & { kind: 'admin' };

function villa(code: string): string {
  const id = villas[code];
  if (!id) throw new Error(`No unit ${code} in the base data.`);
  return id;
}

function enquiry(extra: Partial<CreateEnquiryInput> = {}, guest = 1): CreateEnquiryInput {
  return {
    guest: testGuest(guest),
    checkIn: day(10),
    checkOut: day(12),
    adults: 2,
    consent: true,
    ...extra,
  };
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

async function forceStatus(enquiryId: string, status: EnquiryStatus): Promise<void> {
  await db()`update app.enquiries set status = ${status} where id = ${enquiryId}`;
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

describe('createEnquiry', () => {
  it('saves a new enquiry with its guest, consent time, ip hash and user agent', async () => {
    const before = Date.now();
    const created = await createEnquiry(
      enquiry({
        children: 1,
        unitsRequested: 2,
        preferredRoom: 'timber-room',
        message: '  Is there parking?  ',
        userAgent: `Mozilla/5.0 ${'x'.repeat(600)}`,
      }),
      VISITOR,
      IP_HASH,
    );

    expect(isReference(created.reference, 'enquiry')).toBe(true);
    expect(created).toMatchObject({
      status: 'new',
      checkIn: day(10),
      checkOut: day(12),
      nights: 2,
      adults: 2,
      children: 1,
      unitsRequested: 2,
      preferredRoom: 'timber-room',
      message: 'Is there parking?',
      roomTypeId: null,
      roomType: null,
      reservation: null,
      handledBy: null,
      handledAt: null,
      handledByName: null,
      internalNotes: null,
      channel: { code: 'direct_website', name: 'Website', kind: 'direct' },
      guest: {
        fullName: 'Test Guest One',
        email: 'test.guest.one@example.com',
        emailNormalised: 'test.guest.one@example.com',
        phone: '+91 00000 00001',
        phoneNormalised: '+910000000001',
      },
    });
    expect(created.userAgent).toHaveLength(400);
    expect(created.consentAt.getTime()).toBeGreaterThanOrEqual(before - 5000);
    expect(created.consentAt.getTime()).toBeLessThanOrEqual(Date.now() + 5000);

    const stored = await db()<{ ipHash: string | null; status: string }[]>`
      select ip_hash as "ipHash", status from app.enquiries where id = ${created.id}
    `;
    expect(stored).toEqual([{ ipHash: IP_HASH, status: 'new' }]);

    // An enquiry never holds nights.
    expect(await tableCount('stay_allocations')).toBe(0);
    expect(await tableCount('reservations')).toBe(0);
    expect(await getEnquiry(created.id)).toEqual(created);
  });

  it('applies defaults: no children, one villa, the website channel', async () => {
    const minimal = await createEnquiry(
      {
        guest: { fullName: 'Test Guest Two', phone: '00000 00002' },
        checkIn: day(0),
        checkOut: day(1),
        adults: 1,
        consent: true,
      },
      VISITOR,
    );
    expect(minimal).toMatchObject({
      children: 0,
      unitsRequested: 1,
      preferredRoom: null,
      message: null,
      userAgent: null,
      channel: { code: 'direct_website' },
      guest: { email: null, phone: '00000 00002' },
    });
  });

  it('returns a message for every field that is wrong', async () => {
    const errors = await fieldErrorsOf(
      createEnquiry(
        {
          guest: { fullName: ' ', email: 'nobody', phone: 'call me' },
          checkIn: 'next week',
          checkOut: '2027-13-01',
          adults: 0,
          children: 1.5,
          unitsRequested: 0,
          preferredRoom: 'Timber Room!',
          message: 'x'.repeat(2001),
          consent: false,
        },
        VISITOR,
      ),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'adults',
      'checkIn',
      'checkOut',
      'children',
      'consent',
      'guest.email',
      'guest.fullName',
      'guest.phone',
      'message',
      'preferredRoom',
      'unitsRequested',
    ]);
    expect(errors.consent).toEqual([
      'Please tick the box to agree to be contacted about this enquiry.',
    ]);
    expect(errors['guest.fullName']).toEqual(['Enter a name.']);
    expect(errors.checkIn).toEqual([
      'Enter a check-in date as a real date, for example 2027-02-14.',
    ]);
    expect(errors.unitsRequested).toEqual(['Ask for at least one villa.']);
    for (const messages of Object.values(errors)) expect(messages).toHaveLength(1);
    expect(await tableCount('enquiries')).toBe(0);
    expect(await tableCount('guests')).toBe(0);
  });

  it('needs a phone number or an email address', async () => {
    const errors = await fieldErrorsOf(
      createEnquiry(
        enquiry({ guest: { fullName: 'Test Guest One', email: ' ', phone: '' } }),
        VISITOR,
      ),
    );
    expect(errors).toEqual({
      'guest.phone': ['Give a phone number or an email address: at least one is needed to reply.'],
    });
  });

  it('refuses a check-in in the past and accepts one today', async () => {
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ checkIn: day(-1), checkOut: day(1) }), VISITOR)),
    ).toEqual({ checkIn: ['Check-in cannot be in the past. Choose today or a later date.'] });

    const today = await createEnquiry(enquiry({ checkIn: day(0), checkOut: day(1) }), VISITOR);
    expect(today.checkIn).toBe(day(0));
  });

  it('keeps the check-in inside the booking window', async () => {
    const lastDay = await createEnquiry(
      enquiry({ checkIn: day(365), checkOut: day(366) }),
      VISITOR,
    );
    expect(lastDay.checkIn).toBe(day(365));

    const errors = await fieldErrorsOf(
      createEnquiry(enquiry({ checkIn: day(366), checkOut: day(367) }), VISITOR),
    );
    expect(errors.checkIn?.[0]).toContain('We take enquiries up to 365 days ahead.');

    await updatePropertySettings({ bookingWindowDays: 30 }, SYSTEM);
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ checkIn: day(31), checkOut: day(32) }), VISITOR)),
    ).toHaveProperty('checkIn');
    await createEnquiry(enquiry({ checkIn: day(30), checkOut: day(32) }), VISITOR);
  });

  it('keeps the stay between the shortest and longest number of nights', async () => {
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ checkIn: day(10), checkOut: day(10) }), VISITOR)),
    ).toEqual({ checkOut: ['Check-out must be after check-in.'] });
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ checkIn: day(10), checkOut: day(8) }), VISITOR)),
    ).toEqual({ checkOut: ['Check-out must be after check-in.'] });

    await createEnquiry(enquiry({ checkIn: day(10), checkOut: day(40) }), VISITOR);
    const tooLong = await fieldErrorsOf(
      createEnquiry(enquiry({ checkIn: day(10), checkOut: day(41) }), VISITOR),
    );
    expect(tooLong.checkOut?.[0]).toContain('30 nights');

    await updatePropertySettings({ minNights: 2, maxNights: 5 }, SYSTEM);
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ checkIn: day(10), checkOut: day(11) }), VISITOR)),
    ).toEqual({ checkOut: ['The shortest stay is 2 nights. Choose a later check-out.'] });
    await createEnquiry(enquiry({ checkIn: day(10), checkOut: day(12) }), VISITOR);
    await createEnquiry(enquiry({ checkIn: day(10), checkOut: day(15) }), VISITOR);
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ checkIn: day(10), checkOut: day(16) }), VISITOR)),
    ).toHaveProperty('checkOut');
  });

  it('limits the number of guests to what one enquiry may cover', async () => {
    await createEnquiry(enquiry({ adults: 30, children: 10 }), VISITOR);
    const errors = await fieldErrorsOf(
      createEnquiry(enquiry({ adults: 30, children: 11 }), VISITOR),
    );
    expect(errors).toEqual({
      adults: ['One enquiry can cover up to 40 guests. For a larger group, please phone us.'],
    });

    await updatePropertySettings({ maxGuestsPerEnquiry: 6 }, SYSTEM);
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ adults: 4, children: 3 }), VISITOR)),
    ).toHaveProperty('adults');
  });

  it('accepts between one villa and the number of villas in service', async () => {
    const all = await createEnquiry(enquiry({ unitsRequested: 5 }), VISITOR);
    expect(all.unitsRequested).toBe(5);
    expect(await fieldErrorsOf(createEnquiry(enquiry({ unitsRequested: 6 }), VISITOR))).toEqual({
      unitsRequested: ['You can ask for up to 5 villas in one enquiry.'],
    });

    await setUnitStatus(villa('villa-5'), { status: 'out_of_service' }, SYSTEM);
    await setUnitStatus(villa('villa-4'), { status: 'out_of_service' }, SYSTEM);
    expect(await fieldErrorsOf(createEnquiry(enquiry({ unitsRequested: 4 }), VISITOR))).toEqual({
      unitsRequested: ['You can ask for up to 3 villas in one enquiry.'],
    });
    await createEnquiry(enquiry({ unitsRequested: 3 }), VISITOR);
  });

  it('does not depend on whether the dates are free', async () => {
    for (const code of ['villa-1', 'villa-2', 'villa-3', 'villa-4', 'villa-5']) {
      await createReservation(
        {
          guest: testGuest(9),
          unitIds: [villa(code)],
          checkIn: day(10),
          checkOut: day(12),
          adults: 2,
          channelCode: 'phone',
        },
        SYSTEM,
      );
    }
    // Every villa is taken, and the enquiry is still accepted: the owner answers it.
    const created = await createEnquiry(enquiry({ unitsRequested: 5 }), VISITOR);
    expect(created.status).toBe('new');
  });

  it('accepts a published room type and counts its own units', async () => {
    const [villaType] = await listRoomTypes();
    if (!villaType) throw new Error('The villa room type is missing.');
    const withType = await createEnquiry(enquiry({ roomTypeId: villaType.id }), VISITOR);
    expect(withType.roomType).toEqual({ id: villaType.id, code: 'villa', name: 'Villa' });

    const cottage = await createRoomType({ code: 'test-cottage', name: 'Test cottage' }, SYSTEM);
    await createUnit(
      { roomTypeId: cottage.id, code: 'test-cottage-1', name: 'Test cottage 1' },
      SYSTEM,
    );
    // Unpublished: a visitor cannot ask for it, the owner can file one.
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ roomTypeId: cottage.id }, 2), VISITOR)),
    ).toHaveProperty('roomTypeId');
    const filed = await createEnquiry(
      enquiry({ roomTypeId: cottage.id, channelCode: 'phone' }, 2),
      SYSTEM,
    );
    expect(filed.channel.code).toBe('phone');
    expect(
      await fieldErrorsOf(
        createEnquiry(enquiry({ roomTypeId: cottage.id, unitsRequested: 2 }, 2), SYSTEM),
      ),
    ).toEqual({ unitsRequested: ['You can ask for 1 villa in one enquiry.'] });
    expect(
      await fieldErrorsOf(
        createEnquiry(enquiry({ roomTypeId: '00000000-0000-4000-8000-000000000000' }, 2), VISITOR),
      ),
    ).toHaveProperty('roomTypeId');
  });

  it('refuses an unknown channel', async () => {
    expect(
      await fieldErrorsOf(createEnquiry(enquiry({ channelCode: 'fax' }), VISITOR)),
    ).toHaveProperty('channelCode');
  });

  it('can be combined with other work in one transaction', async () => {
    const reference = await withTransaction(async (tx) => {
      const created = await createEnquiryInTx(tx, enquiry(), VISITOR, IP_HASH);
      // What the enquiry form does next: put a notification in the outbox.
      await tx`
        insert into app.notification_outbox
          (kind, recipient, subject, body_text, related_type, related_id)
        values
          ('enquiry_received_owner', 'owner@example.com', ${`New enquiry ${created.reference}`},
           'Test body', 'enquiry', ${created.id})
      `;
      return created.reference;
    });
    const outbox = await db()<{ subject: string }[]>`
      select subject from app.notification_outbox where subject = ${`New enquiry ${reference}`}
    `;
    expect(outbox).toHaveLength(1);
    await db()`delete from app.notification_outbox where subject = ${`New enquiry ${reference}`}`;

    // When the caller's part fails, the enquiry is not saved either.
    await expect(
      withTransaction(async (tx) => {
        await createEnquiryInTx(tx, enquiry({}, 2), VISITOR);
        await tx`insert into app.notification_outbox (kind) values ('enquiry_ack_guest')`;
      }),
    ).rejects.toMatchObject({ code: '23502' });
    expect(await tableCount('enquiries')).toBe(1);
    expect(await tableCount('guests')).toBe(1);
  });
});

describe('listing and reading enquiries', () => {
  it('filters, searches and pages, newest first', async () => {
    const first = await createEnquiry(enquiry({ message: 'Anniversary trip' }, 1), VISITOR);
    const second = await createEnquiry(
      enquiry({ checkIn: day(20), checkOut: day(22), message: 'Bird watching' }, 2),
      VISITOR,
    );
    const third = await createEnquiry(enquiry({ checkIn: day(30), checkOut: day(33) }, 3), VISITOR);
    // Three enquiries made in one moment: give them distinct times.
    await db()`update app.enquiries set created_at = now() - interval '2 hours' where id = ${first.id}`;
    await db()`update app.enquiries set created_at = now() - interval '1 hour' where id = ${second.id}`;
    await setEnquiryStatus(second.id, 'contacted', SYSTEM);

    const all = await listEnquiries();
    expect(all.total).toBe(3);
    expect(all.items.map((item) => item.reference)).toEqual([
      third.reference,
      second.reference,
      first.reference,
    ]);
    expect(all.items[0]).toMatchObject({
      guest: { fullName: 'Test Guest Three', phone: '+91 00000 00003' },
      channel: { code: 'direct_website' },
      reservation: null,
      nights: 3,
    });

    expect((await listEnquiries({ status: [] })).total).toBe(3);
    expect((await listEnquiries({ status: 'new' })).items.map((item) => item.id)).toEqual([
      third.id,
      first.id,
    ]);
    expect(
      (await listEnquiries({ status: ['contacted', 'closed'] })).items.map((item) => item.id),
    ).toEqual([second.id]);
    expect((await listEnquiries({ search: 'bird' })).items.map((item) => item.id)).toEqual([
      second.id,
    ]);
    expect(
      (await listEnquiries({ search: first.reference.toLowerCase() })).items.map((item) => item.id),
    ).toEqual([first.id]);
    expect(
      (await listEnquiries({ search: third.reference.replace('-', '') })).items.map(
        (item) => item.id,
      ),
    ).toEqual([third.id]);
    expect((await listEnquiries({ search: '00000 00003' })).items.map((item) => item.id)).toEqual([
      third.id,
    ]);
    expect(
      (await listEnquiries({ checkInFrom: day(20), checkInTo: day(30) })).items.map(
        (item) => item.id,
      ),
    ).toEqual([second.id]);
    expect(
      (await listEnquiries({ receivedFrom: new Date(Date.now() - 90 * 60_000) })).items.map(
        (item) => item.id,
      ),
    ).toEqual([third.id, second.id]);
    expect((await listEnquiries({ guestId: first.guest.id })).total).toBe(1);

    const page = await listEnquiries({ page: 2, pageSize: 2 });
    expect(page.items.map((item) => item.id)).toEqual([first.id]);
    expect(page).toMatchObject({ total: 3, page: 2, pageSize: 2, pageCount: 2 });
    expect((await listEnquiries({ page: 5, pageSize: 2 })).total).toBe(3);

    expect(await countEnquiriesByStatus()).toEqual({
      new: 2,
      contacted: 1,
      converted: 0,
      declined: 0,
      spam: 0,
      closed: 0,
    });
  });

  it('finds an enquiry by reference and reports unknown ones', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    const typed = ` ${created.reference.toLowerCase().replace('-', '')} `;
    expect((await getEnquiryByReference(typed)).id).toBe(created.id);
    await expect(getEnquiryByReference('SH-222222')).rejects.toBeInstanceOf(NotFoundError);
    await expect(getEnquiry('00000000-0000-4000-8000-000000000000')).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('setEnquiryStatus and notes', () => {
  it('allows exactly the listed moves and refuses every other one', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    const allowed: string[] = [];
    for (const from of ENQUIRY_STATUSES) {
      for (const to of ENQUIRY_STATUSES) {
        if (from === to) continue;
        await forceStatus(created.id, from);
        const outcome = await setEnquiryStatus(created.id, to, SYSTEM).then(
          (detail) => detail,
          (error: unknown) => error,
        );
        if (outcome instanceof InvalidTransitionError) {
          expect(outcome).toMatchObject({ entity: 'enquiry', from, to });
          expect(outcome.allowed).toEqual(ENQUIRY_TRANSITIONS[from]);
          expect((await getEnquiry(created.id)).status).toBe(from);
        } else {
          expect(outcome).toMatchObject({ status: to });
          allowed.push(`${from}>${to}`);
        }
      }
    }
    expect(allowed).toEqual([
      'new>contacted',
      'new>declined',
      'new>spam',
      'new>closed',
      'contacted>declined',
      'contacted>spam',
      'contacted>closed',
      'declined>contacted',
      'declined>closed',
      'spam>new',
      'closed>contacted',
    ]);
  });

  it('records who handled the enquiry and when', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    const contacted = await setEnquiryStatus(created.id, 'contacted', admin);
    expect(contacted.handledBy).toBe(admin.adminId);
    expect(contacted.handledByName).toBe('Booking Tests');
    expect(contacted.handledAt).toBeInstanceOf(Date);

    // A change by the system keeps the name of the person who handled it.
    const closed = await setEnquiryStatus(created.id, 'closed', SYSTEM);
    expect(closed.handledBy).toBe(admin.adminId);

    // Asking for the status it already has is not a change.
    const again = await setEnquiryStatus(created.id, 'closed', SYSTEM);
    expect(again.status).toBe('closed');
    expect(await auditRows({ action: 'enquiry.status' })).toHaveLength(2);
    await expect(setEnquiryStatus(created.id, 'answered' as never, SYSTEM)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('appends internal notes with time and author', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    await addEnquiryNote(created.id, '  Phoned, no answer.  ', admin);
    const noted = await addEnquiryNote(created.id, 'Sent a WhatsApp message.', SYSTEM);

    const lines = (noted.internalNotes ?? '').split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(
      /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}, Booking Tests: Phoned, no answer\.$/,
    );
    expect(lines[1]).toMatch(/, Booking tests: Sent a WhatsApp message\.$/);
    // Notes do not change the status.
    expect(noted.status).toBe('new');

    expect(await fieldErrorsOf(addEnquiryNote(created.id, '   ', SYSTEM))).toHaveProperty('note');
    expect(
      await fieldErrorsOf(addEnquiryNote(created.id, 'x'.repeat(2001), SYSTEM)),
    ).toHaveProperty('note');
  });
});

describe('convertEnquiryToReservation', () => {
  it('creates the reservation on the chosen units and marks the enquiry converted', async () => {
    const created = await createEnquiry(
      enquiry({ adults: 4, children: 1, unitsRequested: 2 }),
      VISITOR,
    );

    const { enquiry: converted, reservation } = await convertEnquiryToReservation(
      created.id,
      {
        unitIds: [villa('villa-2'), villa('villa-3')],
        status: 'tentative',
        quotedTotalMinor: 2_400_000,
        notes: 'Quoted on the phone',
      },
      admin,
    );

    expect(isReference(reservation.reference, 'reservation')).toBe(true);
    expect(reservation).toMatchObject({
      status: 'tentative',
      enquiryId: created.id,
      enquiry: { id: created.id, reference: created.reference, status: 'converted' },
      guestId: created.guestId,
      checkIn: created.checkIn,
      checkOut: created.checkOut,
      adults: 4,
      children: 1,
      quotedTotalMinor: 2_400_000,
      notes: 'Quoted on the phone',
      createdBy: admin.adminId,
      channel: { code: 'direct_website' },
    });
    expect(reservation.units.map((unit) => unit.code)).toEqual(['villa-2', 'villa-3']);
    expect(converted).toMatchObject({
      status: 'converted',
      handledBy: admin.adminId,
      reservation: { id: reservation.id, reference: reservation.reference, status: 'tentative' },
    });
    expect(converted.auditTrail.map((entry) => entry.action)).toEqual([
      'enquiry.convert',
      'enquiry.create',
    ]);

    const listed = await listEnquiries({ status: 'converted' });
    expect(listed.items[0]?.reservation?.reference).toBe(reservation.reference);
    expect(await tableCount('guests')).toBe(1);
  });

  it('can book other dates and numbers than the guest first asked for', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    await setEnquiryStatus(created.id, 'contacted', SYSTEM);
    const { reservation } = await convertEnquiryToReservation(
      created.id,
      {
        unitIds: [villa('villa-1')],
        status: 'confirmed',
        checkIn: day(11),
        checkOut: day(14),
        adults: 3,
        children: 0,
      },
      SYSTEM,
    );
    expect(reservation).toMatchObject({
      status: 'confirmed',
      checkIn: day(11),
      checkOut: day(14),
      adults: 3,
    });
    // The enquiry keeps what the guest asked for.
    expect(await getEnquiry(created.id)).toMatchObject({ checkIn: day(10), checkOut: day(12) });
  });

  it('changes nothing when a chosen unit is not free', async () => {
    const holder = await createReservation(
      {
        guest: testGuest(5),
        unitIds: [villa('villa-2')],
        checkIn: day(11),
        checkOut: day(13),
        adults: 2,
        channelCode: 'phone',
        status: 'confirmed',
      },
      SYSTEM,
    );
    const created = await createEnquiry(enquiry(), VISITOR);
    const auditBefore = (await auditRows()).length;

    const error = await convertEnquiryToReservation(
      created.id,
      { unitIds: [villa('villa-1'), villa('villa-2')], status: 'confirmed' },
      SYSTEM,
    ).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(UnitUnavailableError);
    expect((error as UnitUnavailableError).conflict?.reservation?.reference).toBe(holder.reference);
    expect((await getEnquiry(created.id)).status).toBe('new');
    expect(await tableCount('reservations')).toBe(1);
    expect((await allocationRows()).map((row) => row.unitCode)).toEqual(['villa-2']);
    expect((await auditRows()).length).toBe(auditBefore);
  });

  it('converts only a new or contacted enquiry, and only once', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    const input = { unitIds: [villa('villa-1')], status: 'confirmed' as const };

    for (const status of ['declined', 'spam', 'closed'] as const) {
      await forceStatus(created.id, status);
      await expect(convertEnquiryToReservation(created.id, input, SYSTEM)).rejects.toMatchObject({
        kind: 'invalid_transition',
        from: status,
        to: 'converted',
      });
    }
    await forceStatus(created.id, 'new');
    const { reservation } = await convertEnquiryToReservation(created.id, input, SYSTEM);

    await expect(
      convertEnquiryToReservation(
        created.id,
        { unitIds: [villa('villa-3')], status: 'confirmed' },
        SYSTEM,
      ),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
    await expect(setEnquiryStatus(created.id, 'closed', SYSTEM)).rejects.toBeInstanceOf(
      InvalidTransitionError,
    );
    await expect(setEnquiryStatus(created.id, 'converted', SYSTEM)).resolves.toMatchObject({
      status: 'converted',
    });
    expect(await tableCount('reservations')).toBe(1);

    // Cancelling the reservation later does not un-convert the enquiry.
    await cancelReservation(reservation.id, { reason: 'Guest cancelled' }, SYSTEM);
    expect(await getEnquiry(created.id)).toMatchObject({
      status: 'converted',
      reservation: { status: 'cancelled' },
    });
    expect((await getReservation(reservation.id)).enquiry?.status).toBe('converted');
  });

  it('validates the conversion input', async () => {
    const created = await createEnquiry(enquiry(), VISITOR);
    expect(
      await fieldErrorsOf(
        convertEnquiryToReservation(created.id, { unitIds: [], status: 'confirmed' }, SYSTEM),
      ),
    ).toEqual({ unitIds: ['Choose at least one villa.'] });
    expect(
      await fieldErrorsOf(
        convertEnquiryToReservation(
          created.id,
          { unitIds: [villa('villa-1')], status: 'checked_in' as never },
          SYSTEM,
        ),
      ),
    ).toHaveProperty('status');
    expect(
      await fieldErrorsOf(
        convertEnquiryToReservation(
          created.id,
          { unitIds: [villa('villa-1')], status: 'confirmed', checkIn: day(12), checkOut: day(12) },
          SYSTEM,
        ),
      ),
    ).toEqual({ checkOut: ['Check-out must be after check-in.'] });
    await expect(
      convertEnquiryToReservation(
        '00000000-0000-4000-8000-000000000000',
        { unitIds: [villa('villa-1')], status: 'confirmed' },
        SYSTEM,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect((await getEnquiry(created.id)).status).toBe('new');
  });
});
