// Every change the booking services make leaves a line in app.audit_log, in
// the same transaction as the change: who, what, which record, before and after.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/lib/audit';
import {
  addEnquiryNote,
  cancelReservation,
  changeReservationDates,
  changeReservationUnits,
  convertEnquiryToReservation,
  createBlock,
  createEnquiry,
  createRatePlan,
  createReservation,
  createRoomType,
  createUnit,
  findOrCreateGuest,
  getEnquiry,
  getReservation,
  publishRatePlan,
  recordReservationPayment,
  removeBlock,
  reopenCancelledReservation,
  setEnquiryStatus,
  setRatePlanPublished,
  setReservationStatus,
  setUnitStatus,
  updateGuest,
  updatePropertySettings,
  updateRatePlan,
  updateReservationDetails,
  updateRoomType,
  updateUnit,
} from '@/lib/booking';
import { db } from '@/lib/db';
import {
  auditRows,
  closeDb,
  day,
  ensureAdmin,
  IP_HASH,
  removeAdmin,
  resetBookingData,
  SYSTEM,
  testGuest,
  villaIds,
  VISITOR,
  type AuditRow,
} from './helpers';

let villas: Record<string, string>;
let admin: Actor & { kind: 'admin' };

function villa(code: string): string {
  const id = villas[code];
  if (!id) throw new Error(`No unit ${code} in the base data.`);
  return id;
}

/** Runs one change and returns exactly the audit entries it wrote. */
async function auditOf<T>(change: () => Promise<T>): Promise<{ result: T; entries: AuditRow[] }> {
  const before = await auditRows();
  const result = await change();
  const after = await auditRows();
  return { result, entries: after.slice(before.length) };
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

describe('who and from where', () => {
  it('records a dashboard user with id, label and ip hash', async () => {
    const { result, entries } = await auditOf(() =>
      createReservation(
        {
          guest: testGuest(1),
          unitIds: [villa('villa-1')],
          checkIn: day(5),
          checkOut: day(7),
          adults: 2,
          channelCode: 'phone',
          status: 'confirmed',
        },
        admin,
        IP_HASH,
      ),
    );
    expect(entries.map((entry) => entry.action)).toEqual(['guest.create', 'reservation.create']);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        actorAdminId: admin.adminId,
        actorLabel: 'Booking Tests',
        ipHash: IP_HASH,
      });
    }
    expect(entries[1]).toMatchObject({
      entityType: 'reservation',
      entityId: result.id,
      before: null,
      after: {
        reference: result.reference,
        status: 'confirmed',
        checkIn: day(5),
        checkOut: day(7),
        units: ['villa-1'],
        guest: 'Test Guest One',
        channel: 'phone',
      },
    });
    expect(entries[1]?.summary).toContain(result.reference);
    expect(entries[1]?.summary).toContain('Villa 1');
  });

  it('records a website visitor and the system without a dashboard user', async () => {
    const visitor = await auditOf(() =>
      createEnquiry(
        { guest: testGuest(2), checkIn: day(5), checkOut: day(7), adults: 2, consent: true },
        VISITOR,
        IP_HASH,
      ),
    );
    expect(visitor.entries.map((entry) => entry.action)).toEqual([
      'guest.create',
      'enquiry.create',
    ]);
    for (const entry of visitor.entries) {
      expect(entry).toMatchObject({
        actorAdminId: null,
        actorLabel: 'Website visitor',
        ipHash: IP_HASH,
      });
    }

    const system = await auditOf(() => setEnquiryStatus(visitor.result.id, 'contacted', SYSTEM));
    expect(system.entries).toHaveLength(1);
    expect(system.entries[0]).toMatchObject({
      actorAdminId: null,
      actorLabel: 'Booking tests',
      ipHash: null,
    });
  });
});

describe('one entry per change', () => {
  it('covers the whole life of an enquiry', async () => {
    const created = await auditOf(() =>
      createEnquiry(
        { guest: testGuest(1), checkIn: day(5), checkOut: day(7), adults: 2, consent: true },
        VISITOR,
      ),
    );
    const enquiryId = created.result.id;
    expect(created.entries[1]).toMatchObject({
      action: 'enquiry.create',
      entityType: 'enquiry',
      entityId: enquiryId,
      after: { reference: created.result.reference, status: 'new', checkIn: day(5) },
    });

    const status = await auditOf(() => setEnquiryStatus(enquiryId, 'contacted', admin));
    expect(status.entries).toHaveLength(1);
    expect(status.entries[0]).toMatchObject({
      action: 'enquiry.status',
      entityId: enquiryId,
      before: { status: 'new' },
      after: { status: 'contacted' },
    });

    const note = await auditOf(() => addEnquiryNote(enquiryId, 'Phoned the guest', admin));
    expect(note.entries).toHaveLength(1);
    expect(note.entries[0]).toMatchObject({
      action: 'enquiry.note',
      entityId: enquiryId,
      after: { note: 'Phoned the guest' },
    });

    const converted = await auditOf(() =>
      convertEnquiryToReservation(
        enquiryId,
        { unitIds: [villa('villa-1')], status: 'tentative' },
        admin,
      ),
    );
    expect(converted.entries.map((entry) => [entry.action, entry.entityType])).toEqual([
      ['reservation.create', 'reservation'],
      ['enquiry.convert', 'enquiry'],
    ]);
    expect(converted.entries[1]).toMatchObject({
      entityId: enquiryId,
      before: { status: 'contacted' },
      after: { status: 'converted', reservation: converted.result.reservation.reference },
    });

    // The record's own trail is what the dashboard shows beside it.
    const trail = (await getEnquiry(enquiryId)).auditTrail;
    expect(trail.map((entry) => entry.action)).toEqual([
      'enquiry.convert',
      'enquiry.note',
      'enquiry.status',
      'enquiry.create',
    ]);
    expect(trail[0]).toMatchObject({ actorLabel: 'Booking Tests', actorAdminId: admin.adminId });
    expect(trail[0]?.at).toBeInstanceOf(Date);
  });

  it('covers the whole life of a reservation', async () => {
    const created = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-1')],
        checkIn: day(0),
        checkOut: day(3),
        adults: 2,
        channelCode: 'phone',
      },
      admin,
    );
    const id = created.id;

    const dates = await auditOf(() =>
      changeReservationDates(id, { checkIn: day(0), checkOut: day(4) }, admin),
    );
    expect(dates.entries).toHaveLength(1);
    expect(dates.entries[0]).toMatchObject({
      action: 'reservation.dates',
      entityId: id,
      before: { checkIn: day(0), checkOut: day(3) },
      after: { checkIn: day(0), checkOut: day(4) },
    });

    const units = await auditOf(() =>
      changeReservationUnits(id, { unitIds: [villa('villa-2'), villa('villa-3')] }, admin),
    );
    expect(units.entries).toHaveLength(1);
    expect(units.entries[0]).toMatchObject({
      action: 'reservation.units',
      before: { units: ['villa-1'] },
      after: { units: ['villa-2', 'villa-3'] },
    });

    const payment = await auditOf(() =>
      recordReservationPayment(id, { quotedTotalMinor: 900_000, paymentStatus: 'pending' }, admin),
    );
    expect(payment.entries).toHaveLength(1);
    expect(payment.entries[0]).toMatchObject({
      action: 'reservation.payment',
      before: { quotedTotalMinor: null, paymentStatus: 'not_requested' },
      after: { quotedTotalMinor: 900_000, paymentStatus: 'pending' },
    });

    const details = await auditOf(() =>
      updateReservationDetails(id, { adults: 4, notes: 'Late arrival' }, admin),
    );
    expect(details.entries).toHaveLength(1);
    expect(details.entries[0]).toMatchObject({
      action: 'reservation.update',
      before: { adults: 2, notes: null },
      after: { adults: 4, notes: 'Late arrival' },
    });

    const confirmed = await auditOf(() => setReservationStatus(id, { status: 'confirmed' }, admin));
    expect(confirmed.entries).toHaveLength(1);
    expect(confirmed.entries[0]).toMatchObject({
      action: 'reservation.status',
      before: { status: 'tentative' },
      after: { status: 'confirmed', holdsNights: true },
    });

    const cancelled = await auditOf(() =>
      cancelReservation(id, { reason: 'Guest fell ill' }, admin),
    );
    expect(cancelled.entries).toHaveLength(1);
    expect(cancelled.entries[0]).toMatchObject({
      action: 'reservation.cancel',
      before: { status: 'confirmed' },
      after: { status: 'cancelled', cancellationReason: 'Guest fell ill', holdsNights: false },
    });

    const reopened = await auditOf(() =>
      reopenCancelledReservation(id, { status: 'confirmed' }, admin),
    );
    expect(reopened.entries).toHaveLength(1);
    expect(reopened.entries[0]).toMatchObject({
      action: 'reservation.reopen',
      before: { status: 'cancelled', cancellationReason: 'Guest fell ill' },
      after: { status: 'confirmed', holdsNights: true },
    });

    const checkedIn = await auditOf(() =>
      setReservationStatus(id, { status: 'checked_in' }, admin),
    );
    const checkedOut = await auditOf(() =>
      setReservationStatus(id, { status: 'checked_out' }, admin),
    );
    expect([...checkedIn.entries, ...checkedOut.entries].map((entry) => entry.after)).toEqual([
      { status: 'checked_in', holdsNights: true },
      { status: 'checked_out', holdsNights: true },
    ]);

    const trail = (await getReservation(id)).auditTrail;
    expect(trail.map((entry) => entry.action)).toEqual([
      'reservation.status',
      'reservation.status',
      'reservation.reopen',
      'reservation.cancel',
      'reservation.status',
      'reservation.update',
      'reservation.payment',
      'reservation.units',
      'reservation.dates',
      'reservation.create',
    ]);
    expect(trail.every((entry) => entry.actorAdminId === admin.adminId)).toBe(true);
  });

  it('covers a no-show', async () => {
    const reservation = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-1')],
        checkIn: day(0),
        checkOut: day(2),
        adults: 2,
        channelCode: 'phone',
        status: 'confirmed',
      },
      admin,
    );
    const { entries } = await auditOf(() =>
      setReservationStatus(reservation.id, { status: 'no_show', reason: 'Never arrived' }, admin),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: 'reservation.status',
      after: { status: 'no_show', reason: 'Never arrived', holdsNights: false },
    });
  });

  it('covers blocks: one entry per unit blocked, one per block removed', async () => {
    const created = await auditOf(() =>
      createBlock(
        {
          unitIds: [villa('villa-1'), villa('villa-2')],
          startsOn: day(5),
          endsOn: day(8),
          reason: 'Monsoon repairs',
        },
        admin,
        IP_HASH,
      ),
    );
    expect(created.entries).toHaveLength(2);
    expect(created.entries.map((entry) => entry.entityId).sort()).toEqual(
      created.result.map((block) => block.id).sort(),
    );
    expect(created.entries[0]).toMatchObject({
      action: 'block.create',
      entityType: 'block',
      actorAdminId: admin.adminId,
      ipHash: IP_HASH,
      after: { unit: 'villa-1', startsOn: day(5), endsOn: day(8), reason: 'Monsoon repairs' },
    });

    const blockId = created.result[0]?.id ?? '';
    const removed = await auditOf(() => removeBlock(blockId, admin));
    expect(removed.entries).toHaveLength(1);
    expect(removed.entries[0]).toMatchObject({
      action: 'block.remove',
      entityId: blockId,
      before: { isActive: true, unit: 'villa-1' },
      after: { isActive: false },
    });
    // Removing it again changes nothing, so it writes nothing.
    expect((await auditOf(() => removeBlock(blockId, admin))).entries).toEqual([]);
  });

  it('covers guests', async () => {
    const created = await auditOf(() =>
      findOrCreateGuest({ fullName: 'Test Guest One', phone: '+91 00000 00001' }, admin),
    );
    expect(created.entries).toHaveLength(1);
    expect(created.entries[0]).toMatchObject({
      action: 'guest.create',
      entityType: 'guest',
      entityId: created.result.guest.id,
      after: { fullName: 'Test Guest One', phone: '+91 00000 00001', email: null },
    });

    // Found again with nothing new: no entry. Found with a new email: one entry.
    expect(
      (
        await auditOf(() =>
          findOrCreateGuest({ fullName: 'T. One', phone: '+91 00000 00001' }, admin),
        )
      ).entries,
    ).toEqual([]);
    const filled = await auditOf(() => findOrCreateGuest(testGuest(1), admin));
    expect(filled.entries).toHaveLength(1);
    expect(filled.entries[0]).toMatchObject({
      action: 'guest.update',
      before: { email: null },
      after: { email: 'test.guest.one@example.com' },
    });

    const updated = await auditOf(() =>
      updateGuest(
        created.result.guest.id,
        { fullName: 'Test Guest Uno', notes: 'Vegetarian' },
        admin,
      ),
    );
    expect(updated.entries).toHaveLength(1);
    expect(updated.entries[0]).toMatchObject({
      action: 'guest.update',
      before: { fullName: 'Test Guest One', notes: null },
      after: { fullName: 'Test Guest Uno', notes: 'Vegetarian' },
    });
  });

  it('covers property settings, room types, units and rate plans', async () => {
    const property = await auditOf(() =>
      updatePropertySettings({ minNights: 2, publicAvailability: true }, admin),
    );
    expect(property.entries).toHaveLength(1);
    expect(property.entries[0]).toMatchObject({
      action: 'property.update',
      entityType: 'property',
      entityId: property.result.id,
      before: { minNights: 1, publicAvailability: false },
      after: { minNights: 2, publicAvailability: true },
    });

    const roomType = await auditOf(() =>
      createRoomType({ code: 'test-dorm', name: 'Test dormitory' }, admin),
    );
    expect(roomType.entries.map((entry) => entry.action)).toEqual(['room_type.create']);
    const roomTypeUpdate = await auditOf(() =>
      updateRoomType(roomType.result.id, { isPublished: true }, admin),
    );
    expect(roomTypeUpdate.entries[0]).toMatchObject({
      action: 'room_type.update',
      entityId: roomType.result.id,
      before: { isPublished: false },
      after: { isPublished: true },
    });

    const unit = await auditOf(() =>
      createUnit(
        { roomTypeId: roomType.result.id, code: 'test-bunk-1', name: 'Test bunk 1' },
        admin,
      ),
    );
    expect(unit.entries.map((entry) => entry.action)).toEqual(['unit.create']);
    const unitUpdate = await auditOf(() =>
      updateUnit(unit.result.id, { name: 'Test bunk A' }, admin),
    );
    expect(unitUpdate.entries[0]).toMatchObject({
      action: 'unit.update',
      before: { name: 'Test bunk 1' },
      after: { name: 'Test bunk A' },
    });
    const unitStatus = await auditOf(() =>
      setUnitStatus(unit.result.id, { status: 'out_of_service' }, admin),
    );
    expect(unitStatus.entries).toHaveLength(1);
    expect(unitStatus.entries[0]).toMatchObject({
      action: 'unit.status',
      entityId: unit.result.id,
      before: { status: 'active' },
      after: { status: 'out_of_service' },
    });

    const plan = await auditOf(() =>
      createRatePlan(
        { name: 'Test rate', basis: 'per_unit_per_night', amountMinor: 400_000 },
        admin,
      ),
    );
    expect(plan.entries.map((entry) => entry.action)).toEqual(['rate_plan.create']);
    const planUpdate = await auditOf(() =>
      updateRatePlan(plan.result.id, { amountMinor: 420_000 }, admin),
    );
    expect(planUpdate.entries[0]).toMatchObject({
      action: 'rate_plan.update',
      before: { amountMinor: 400_000 },
      after: { amountMinor: 420_000 },
    });
    const published = await auditOf(() => publishRatePlan(plan.result.id, admin));
    const withdrawn = await auditOf(() => setRatePlanPublished(plan.result.id, false, admin));
    expect([...published.entries, ...withdrawn.entries].map((entry) => entry.action)).toEqual([
      'rate_plan.publish',
      'rate_plan.unpublish',
    ]);
  });
});

describe('what is not written', () => {
  it('writes nothing for a change that was refused', async () => {
    const holder = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villa('villa-1')],
        checkIn: day(5),
        checkOut: day(8),
        adults: 2,
        channelCode: 'phone',
        status: 'confirmed',
      },
      admin,
    );
    const refused = await auditOf(async () => {
      const attempts = [
        createReservation(
          {
            guest: testGuest(2),
            unitIds: [villa('villa-1')],
            checkIn: day(6),
            checkOut: day(7),
            adults: 2,
            channelCode: 'phone',
          },
          admin,
        ),
        createBlock(
          { unitIds: [villa('villa-1')], startsOn: day(6), endsOn: day(7), reason: 'Repairs' },
          admin,
        ),
        setReservationStatus(holder.id, { status: 'checked_out' }, admin),
        cancelReservation(holder.id, { reason: '' }, admin),
        createEnquiry(
          { guest: testGuest(3), checkIn: day(-5), checkOut: day(-3), adults: 2, consent: true },
          VISITOR,
        ),
        updatePropertySettings({ minNights: 0 }, admin),
      ];
      return Promise.allSettled(attempts);
    });
    expect(refused.result.map((outcome) => outcome.status)).toEqual(Array(6).fill('rejected'));
    expect(refused.entries).toEqual([]);
  });

  it('cannot be edited or deleted: the log is append-only', async () => {
    await createEnquiry(
      { guest: testGuest(1), checkIn: day(5), checkOut: day(7), adults: 2, consent: true },
      VISITOR,
    );
    await expect(db()`update app.audit_log set summary = 'changed'`).rejects.toMatchObject({
      code: 'SH003',
    });
    await expect(db()`delete from app.audit_log`).rejects.toMatchObject({ code: 'SH003' });
    expect(await auditRows()).toHaveLength(2);
  });
});
