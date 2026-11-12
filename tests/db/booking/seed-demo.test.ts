// The demo data used by other automated tests, and the dashboard numbers read
// from it.
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  countEnquiriesByStatus,
  getCalendar,
  getDashboardSummary,
  getEnquiry,
  getReservation,
  listBlocks,
  listEnquiries,
  listGuests,
  listReservations,
  setReservationStatus,
  UnitUnavailableError,
  createReservation,
  type ReservationStatus,
} from '@/lib/booking';
import { db } from '@/lib/db';
import { seedDemoData, type DemoSeedResult } from '../../../db/seed/seed-demo';
import {
  auditRows,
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

beforeAll(async () => {
  await resetBookingData();
  villas = await villaIds();
});
beforeEach(resetBookingData);
afterAll(async () => {
  await resetBookingData();
  await closeDb();
});

describe('seedDemoData', () => {
  it('creates fictional guests, enquiries in every status, reservations in every status and two blocks', async () => {
    const demo = await seedDemoData(db());

    expect(demo.today).toBe(day(0));

    const guests = await listGuests({ pageSize: 100 });
    expect(guests.total).toBe(9);
    for (const guest of guests.items) {
      expect(guest.fullName).toMatch(/^Test Guest (One|Two|Three|Four|Five|Six|Seven|Eight|Nine)$/);
      expect(guest.email).toMatch(/^test\.guest\.[a-z]+@example\.com$/);
      expect(guest.phone).toMatch(/^\+91 00000 0000\d$/);
    }

    expect(await countEnquiriesByStatus()).toEqual({
      new: 1,
      contacted: 1,
      converted: 1,
      declined: 1,
      spam: 1,
      closed: 1,
    });
    for (const [status, record] of Object.entries(demo.enquiries)) {
      const enquiry = await getEnquiry(record.id);
      expect(enquiry.status).toBe(status);
      expect(enquiry.reference).toBe(record.reference);
      expect(enquiry.checkIn >= demo.today).toBe(true);
    }

    const expected: Record<keyof DemoSeedResult['reservations'], ReservationStatus> = {
      checkedIn: 'checked_in',
      checkedOut: 'checked_out',
      arrivingToday: 'confirmed',
      tentative: 'tentative',
      fromEnquiry: 'confirmed',
      cancelled: 'cancelled',
      noShow: 'no_show',
      enteredFromOta: 'confirmed',
    };
    const statuses = new Set<string>();
    for (const [key, status] of Object.entries(expected)) {
      const record = demo.reservations[key as keyof DemoSeedResult['reservations']];
      const reservation = await getReservation(record.id);
      expect(reservation.status, key).toBe(status);
      statuses.add(reservation.status);
      // Everything lies within the 60 days from today, give or take the few
      // days back that a checked-out stay needs.
      expect(reservation.checkIn >= day(-3), key).toBe(true);
      expect(reservation.checkOut <= day(60), key).toBe(true);
    }
    expect(statuses.size).toBe(6);
    expect(await tableCount('reservations')).toBe(8);

    const fromEnquiry = await getReservation(demo.reservations.fromEnquiry.id);
    expect(fromEnquiry.enquiry?.reference).toBe(demo.enquiries.converted.reference);
    const ota = await getReservation(demo.reservations.enteredFromOta.id);
    expect(ota).toMatchObject({
      externalReference: 'DEMO-MMT-0001',
      channel: { code: 'makemytrip', kind: 'ota' },
    });

    const blocks = await listBlocks();
    expect(blocks.map((block) => [block.unit.code, block.startsOn, block.endsOn])).toEqual([
      ['villa-5', day(18), day(21)],
      ['villa-4', day(40), day(42)],
    ]);
    expect(demo.blocks.map((block) => block.id).sort()).toEqual(
      blocks.map((block) => block.id).sort(),
    );
    expect(blocks.every((block) => block.reason.startsWith('Demo block'))).toBe(true);
  });

  it('is consistent: no double booking, every reservation has its allocations and audit trail', async () => {
    const demo = await seedDemoData(db());
    expect(await countDoubleBookedNights()).toBe(0);

    const all = await listReservations({ pageSize: 100 });
    for (const item of all.items) {
      const detail = await getReservation(item.id);
      expect(detail.allocations.length).toBe(detail.units.length);
      const holds = !['cancelled', 'no_show'].includes(detail.status);
      expect(detail.allocations.every((allocation) => allocation.isActive === holds)).toBe(true);
      expect(detail.auditTrail.at(-1)?.action).toBe('reservation.create');
    }

    // The nights a cancelled stay and a no-show gave up can be booked.
    const cancelled = await getReservation(demo.reservations.cancelled.id);
    const rebooked = await createReservation(
      {
        guest: testGuest(1),
        unitIds: cancelled.units.map((unit) => unit.id),
        checkIn: cancelled.checkIn,
        checkOut: cancelled.checkOut,
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    expect(rebooked.status).toBe('tentative');
    // And a held night cannot.
    await expect(
      createReservation(
        {
          guest: testGuest(1),
          unitIds: [villas['villa-1'] ?? ''],
          checkIn: day(15),
          checkOut: day(16),
          adults: 2,
          channelCode: 'phone',
        },
        SYSTEM,
      ),
    ).rejects.toBeInstanceOf(UnitUnavailableError);

    // The newest enquiry is the new one; the list has a natural order.
    const enquiries = await listEnquiries();
    expect(enquiries.items.map((item) => item.status)).toEqual([
      'new',
      'contacted',
      'converted',
      'declined',
      'spam',
      'closed',
    ]);
    expect((await auditRows({ action: 'enquiry.create' })).length).toBe(6);
  });

  it('refuses to run twice and then leaves everything as it was', async () => {
    await seedDemoData(db());
    const before = {
      guests: await tableCount('guests'),
      enquiries: await tableCount('enquiries'),
      reservations: await tableCount('reservations'),
      allocations: await tableCount('stay_allocations'),
      audit: (await auditRows()).length,
    };
    await expect(seedDemoData(db())).rejects.toThrow('Demo data is already present');
    expect({
      guests: await tableCount('guests'),
      enquiries: await tableCount('enquiries'),
      reservations: await tableCount('reservations'),
      allocations: await tableCount('stay_allocations'),
      audit: (await auditRows()).length,
    }).toEqual(before);
  });

  it('is all-or-nothing when the calendar is not empty', async () => {
    // Something already holds villa-4 on a night the demo data wants.
    await createReservation(
      {
        guest: { fullName: 'Existing Guest', email: 'existing.guest@example.com' },
        unitIds: [villas['villa-4'] ?? ''],
        checkIn: day(8),
        checkOut: day(9),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    await expect(seedDemoData(db())).rejects.toBeInstanceOf(UnitUnavailableError);
    expect(await tableCount('reservations')).toBe(1);
    expect(await tableCount('enquiries')).toBe(0);
    expect(await tableCount('guests')).toBe(1);
  });

  it('runs on a plain connection, as a test setup script would open it', async () => {
    const plain = postgres(process.env.DATABASE_URL ?? '', { max: 1, onnotice: () => {} });
    try {
      const demo = await seedDemoData(plain);
      expect(demo.today).toBe(day(0));
      expect(Object.keys(demo.reservations)).toHaveLength(8);
    } finally {
      await plain.end({ timeout: 5 });
    }
    expect(await tableCount('reservations')).toBe(8);
  });
});

describe('getDashboardSummary', () => {
  it('is all zeros on an empty calendar', async () => {
    const summary = await getDashboardSummary();
    expect(summary).toMatchObject({
      today: day(0),
      newEnquiries: 0,
      arrivals: [],
      departures: [],
      inHouse: { reservations: 0, units: 0, guests: 0 },
      tentativeReservations: 0,
      upcoming: [],
    });
    expect(summary.occupancy).toHaveLength(14);
    expect(summary.occupancy[0]).toEqual({
      date: day(0),
      sellableUnits: 5,
      takenUnits: 0,
      freeUnits: 5,
    });
    expect(summary.occupancy[13]?.date).toBe(day(13));
  });

  it('reports the demo data correctly', async () => {
    const demo = await seedDemoData(db());
    const summary = await getDashboardSummary();

    expect(summary.today).toBe(demo.today);
    expect(summary.newEnquiries).toBe(1);
    expect(summary.arrivals.map((item) => item.reference)).toEqual([
      demo.reservations.arrivingToday.reference,
    ]);
    expect(summary.arrivals[0]).toMatchObject({
      status: 'confirmed',
      guest: { fullName: 'Test Guest Six' },
      channel: { code: 'whatsapp' },
      units: [{ code: 'villa-3', name: 'Villa 3' }],
    });
    // The no-show also ended today, but it released its nights: not a departure.
    expect(summary.departures.map((item) => item.reference)).toEqual([
      demo.reservations.checkedOut.reference,
    ]);
    expect(summary.inHouse).toEqual({ reservations: 1, units: 1, guests: 3 });
    expect(summary.tentativeReservations).toBe(1);

    //                                                   night: 0  1  2  3  4  5  6  7  8  9 10 11 12 13
    expect(summary.occupancy.map((night) => night.takenUnits)).toEqual([
      2, 2, 0, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 0,
    ]);
    expect(summary.occupancy.map((night) => night.freeUnits)).toEqual([
      3, 3, 5, 5, 5, 5, 5, 3, 3, 5, 5, 5, 5, 5,
    ]);
    expect(summary.occupancy.every((night) => night.sellableUnits === 5)).toBe(true);

    expect(summary.upcoming.map((item) => item.reference)).toEqual([
      demo.reservations.tentative.reference,
      demo.reservations.fromEnquiry.reference,
      demo.reservations.enteredFromOta.reference,
    ]);
    expect(summary.upcoming[0]?.units.map((unit) => unit.code)).toEqual(['villa-4', 'villa-5']);

    // The dashboard and the calendar tell the same story.
    const calendar = await getCalendar({ startsOn: day(0), endsOn: day(14) });
    expect(calendar.freeUnitsByDay).toEqual(summary.occupancy.map((night) => night.freeUnits));
  });

  it('follows changes as they happen', async () => {
    const demo = await seedDemoData(db());
    await setReservationStatus(
      demo.reservations.arrivingToday.id,
      { status: 'checked_in' },
      SYSTEM,
    );
    await setReservationStatus(demo.reservations.checkedIn.id, { status: 'checked_out' }, SYSTEM);

    const summary = await getDashboardSummary({ upcomingLimit: 2 });
    expect(summary.inHouse).toEqual({ reservations: 1, units: 1, guests: 2 });
    // Still listed as today's arrival, now with its new status.
    expect(summary.arrivals.map((item) => item.status)).toEqual(['checked_in']);
    expect(summary.upcoming).toHaveLength(2);
  });

  it('can report on another day, in exactly five queries', async () => {
    const demo = await seedDemoData(db());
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
      const summary = await getDashboardSummary({ today: day(7) }, observed);
      expect(statements).toHaveLength(5);
      expect(summary.today).toBe(day(7));
      expect(summary.arrivals.map((item) => item.reference)).toEqual([
        demo.reservations.tentative.reference,
      ]);
      expect(summary.departures).toEqual([]);
      expect(summary.occupancy[0]).toMatchObject({ date: day(7), takenUnits: 2 });
      expect(summary.upcoming.map((item) => item.reference)).toEqual([
        demo.reservations.fromEnquiry.reference,
        demo.reservations.enteredFromOta.reference,
      ]);
    } finally {
      await observed.end({ timeout: 5 });
    }
  });
});
