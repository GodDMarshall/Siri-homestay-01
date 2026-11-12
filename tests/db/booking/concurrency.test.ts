// Many people saving at the same instant. The database decides every race, and
// the services must turn each lost race into a clean UnitUnavailableError:
// never a double booking, never a half-written reservation, never a deadlock
// error leaking out.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelReservation,
  changeReservationDates,
  convertEnquiryToReservation,
  createBlock,
  createEnquiry,
  createReservation,
  findOrCreateGuest,
  reopenCancelledReservation,
  UnitUnavailableError,
  type Block,
  type CreateReservationInput,
  type GuestInput,
  type ReservationDetail,
} from '@/lib/booking';
import {
  allocationRows,
  auditRows,
  closeDb,
  countDoubleBookedNights,
  day,
  resetBookingData,
  SYSTEM,
  tableCount,
  VISITOR,
  villaIds,
} from './helpers';

let villas: Record<string, string>;
const CODES = ['villa-1', 'villa-2', 'villa-3', 'villa-4', 'villa-5'] as const;

function villa(code: string): string {
  const id = villas[code];
  if (!id) throw new Error(`No unit ${code} in the base data.`);
  return id;
}

/** A different fictional guest for every attempt, so guests never serialise the race. */
function guest(index: number): GuestInput {
  return {
    fullName: `Test Guest Number ${index}`,
    email: `test.guest.${index}@example.com`,
    phone: `+91 00000 ${String(10_000 + index)}`,
  };
}

function stay(
  unitCodes: readonly string[],
  from: number,
  to: number,
  guestIndex: number,
): CreateReservationInput {
  return {
    guest: guest(guestIndex),
    unitIds: unitCodes.map(villa),
    checkIn: day(from),
    checkOut: day(to),
    adults: 2,
    channelCode: 'phone',
    status: 'confirmed',
  };
}

function split<T>(results: PromiseSettledResult<T>[]): { won: T[]; lost: unknown[] } {
  const won: T[] = [];
  const lost: unknown[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') won.push(result.value);
    else lost.push(result.reason);
  }
  return { won, lost };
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

describe('simultaneous reservations for the same unit and nights', () => {
  it('lets exactly one of 24 succeed', async () => {
    const attempts = 24;
    const results = await Promise.allSettled(
      Array.from({ length: attempts }, (_, index) =>
        createReservation(stay(['villa-1'], 10, 13, index), SYSTEM),
      ),
    );
    const { won, lost } = split(results);

    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(attempts - 1);
    const winner = won[0] as ReservationDetail;

    // Every loser was told the same, true thing: who holds the villa.
    for (const error of lost) {
      expect(error).toBeInstanceOf(UnitUnavailableError);
      const unavailable = error as UnitUnavailableError;
      expect(unavailable.reason).toBe('taken');
      expect(unavailable.unit?.code).toBe('villa-1');
      expect(unavailable.requested).toEqual({ startsOn: day(10), endsOn: day(13) });
      expect(unavailable.conflict?.reservation?.reference).toBe(winner.reference);
    }

    // The database holds exactly the winner, and nothing of the losers.
    expect(await tableCount('reservations')).toBe(1);
    expect(await tableCount('guests')).toBe(1);
    const allocations = await allocationRows();
    expect(allocations).toHaveLength(1);
    expect(allocations[0]).toMatchObject({
      unitCode: 'villa-1',
      reservationId: winner.id,
      startsOn: day(10),
      endsOn: day(13),
      isActive: true,
    });
    expect(await auditRows({ action: 'reservation.create' })).toHaveLength(1);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('gives the same answer round after round', async () => {
    const rounds = 12;
    const attempts = 8;
    for (let round = 0; round < rounds; round += 1) {
      const from = 20 + round * 3;
      const results = await Promise.allSettled(
        Array.from({ length: attempts }, (_, index) =>
          createReservation(stay(['villa-2'], from, from + 2, round * attempts + index), SYSTEM),
        ),
      );
      const { won, lost } = split(results);
      expect(won, `round ${round}`).toHaveLength(1);
      expect(
        lost.every((error) => error instanceof UnitUnavailableError),
        `round ${round}`,
      ).toBe(true);
    }
    expect(await tableCount('reservations')).toBe(rounds);
    expect(await tableCount('stay_allocations')).toBe(rounds);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('lets exactly one win when the stays only partly overlap', async () => {
    // Every pair of these shares the night of day 12.
    const windows: [number, number][] = [
      [10, 13],
      [11, 14],
      [12, 13],
      [12, 16],
      [9, 13],
      [8, 15],
      [12, 14],
      [11, 13],
    ];
    const results = await Promise.allSettled(
      windows.map(([from, to], index) =>
        createReservation(stay(['villa-3'], from, to, index), SYSTEM),
      ),
    );
    const { won, lost } = split(results);
    expect(won).toHaveLength(1);
    expect(lost.every((error) => error instanceof UnitUnavailableError)).toBe(true);
    expect(await tableCount('stay_allocations')).toBe(1);
  });
});

describe('simultaneous reservations that do not compete', () => {
  it('all succeed on different units for the same nights', async () => {
    const results = await Promise.allSettled(
      CODES.map((code, index) => createReservation(stay([code], 10, 13, index), SYSTEM)),
    );
    const { won, lost } = split(results);
    expect(lost).toEqual([]);
    expect(won).toHaveLength(5);
    expect(new Set(won.map((reservation) => reservation.reference)).size).toBe(5);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('all succeed back to back on one unit', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        createReservation(stay(['villa-4'], 10 + index * 2, 12 + index * 2, index), SYSTEM),
      ),
    );
    const { won, lost } = split(results);
    expect(lost).toEqual([]);
    expect(won).toHaveLength(10);
    expect(await countDoubleBookedNights()).toBe(0);
  });
});

describe('simultaneous reservations for several units', () => {
  it('never leaves a partial reservation and never double-books, whatever the order of units', async () => {
    const requests: (readonly string[])[] = [
      ['villa-1', 'villa-2'],
      ['villa-2', 'villa-1'],
      ['villa-2', 'villa-3'],
      ['villa-3', 'villa-2', 'villa-1'],
      ['villa-3', 'villa-4'],
      ['villa-4', 'villa-5'],
      ['villa-5', 'villa-1'],
      ['villa-1'],
      ['villa-3'],
      ['villa-5', 'villa-4', 'villa-3', 'villa-2', 'villa-1'],
      ['villa-4', 'villa-2'],
      ['villa-5'],
    ];
    const results = await Promise.allSettled(
      requests.map((codes, index) => createReservation(stay(codes, 10, 12, index), SYSTEM)),
    );
    const { won, lost } = split(results);

    expect(won.length).toBeGreaterThanOrEqual(1);
    // A lost race is always reported as "unit unavailable", never as a
    // deadlock or any other database error.
    for (const error of lost) expect(error).toBeInstanceOf(UnitUnavailableError);

    // All-or-nothing: each winner holds every unit it asked for ...
    for (const reservation of won) {
      expect(reservation.allocations).toHaveLength(reservation.units.length);
      expect(reservation.allocations.every((allocation) => allocation.isActive)).toBe(true);
    }
    // ... and nothing else is in the table.
    const heldUnits = won.flatMap((reservation) => reservation.units.map((unit) => unit.code));
    expect(new Set(heldUnits).size).toBe(heldUnits.length);
    const allocations = await allocationRows();
    expect(allocations.map((row) => row.unitCode).sort()).toEqual([...heldUnits].sort());
    expect(await tableCount('reservations')).toBe(won.length);
    expect(await tableCount('guests')).toBe(won.length);
    expect(await countDoubleBookedNights()).toBe(0);
  });

  it('survives a storm of random overlapping requests', async () => {
    // A fixed pseudo-random sequence, so a failure can be reproduced.
    let seed = 20_261_112;
    const next = (bound: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % bound;
    };
    const requests = Array.from({ length: 60 }, (_, index) => {
      const count = 1 + next(3);
      const codes = [...CODES].sort(() => next(3) - 1).slice(0, count);
      const from = 30 + next(12);
      return stay(codes, from, from + 1 + next(4), index);
    });

    const results = await Promise.allSettled(
      requests.map((request) => createReservation(request, SYSTEM)),
    );
    const { won, lost } = split(results);

    for (const error of lost) expect(error).toBeInstanceOf(UnitUnavailableError);
    expect(won.length + lost.length).toBe(60);
    expect(won.length).toBeGreaterThan(0);
    expect(await countDoubleBookedNights()).toBe(0);
    expect(await tableCount('reservations')).toBe(won.length);
    const expectedAllocations = won.reduce(
      (total, reservation) => total + reservation.units.length,
      0,
    );
    expect(await tableCount('stay_allocations')).toBe(expectedAllocations);
  });
});

describe('other writers racing for the same nights', () => {
  it('lets exactly one of several blocks and reservations hold the unit', async () => {
    const results = await Promise.allSettled([
      ...Array.from({ length: 6 }, (_, index) =>
        createReservation(stay(['villa-1'], 10, 12, index), SYSTEM),
      ),
      ...Array.from({ length: 6 }, (_, index) =>
        createBlock(
          {
            unitIds: [villa('villa-1')],
            startsOn: day(11),
            endsOn: day(14),
            reason: `Race ${index}`,
          },
          SYSTEM,
        ),
      ),
    ]);
    const { won, lost } = split<ReservationDetail | Block[]>(results);
    expect(won).toHaveLength(1);
    expect(lost.every((error) => error instanceof UnitUnavailableError)).toBe(true);
    expect(await allocationRows({ activeOnly: true })).toHaveLength(1);
  });

  it('lets a reopened reservation and a new one race: one holds the nights', async () => {
    for (let round = 0; round < 6; round += 1) {
      const from = 10 + round * 4;
      const original = await createReservation(stay(['villa-2'], from, from + 3, round), SYSTEM);
      await cancelReservation(original.id, { reason: 'Guest changed plans' }, SYSTEM);

      const results = await Promise.allSettled([
        reopenCancelledReservation(original.id, { status: 'confirmed' }, SYSTEM),
        createReservation(stay(['villa-2'], from + 1, from + 2, 100 + round), SYSTEM),
      ]);
      const { won, lost } = split(results);
      expect(won, `round ${round}`).toHaveLength(1);
      expect(lost[0], `round ${round}`).toBeInstanceOf(UnitUnavailableError);
    }
    expect(await countDoubleBookedNights()).toBe(0);
    // Six originals plus, in each round, either the reopened original or the newcomer.
    const active = await allocationRows({ activeOnly: true });
    expect(active).toHaveLength(6);
  });

  it('lets two neighbours race to extend into the same free night: one succeeds', async () => {
    const left = await createReservation(stay(['villa-3'], 10, 12, 1), SYSTEM);
    const right = await createReservation(stay(['villa-3'], 13, 15, 2), SYSTEM);

    const results = await Promise.allSettled([
      changeReservationDates(left.id, { checkIn: day(10), checkOut: day(13) }, SYSTEM),
      changeReservationDates(right.id, { checkIn: day(12), checkOut: day(15) }, SYSTEM),
    ]);
    const { won, lost } = split(results);
    expect(won).toHaveLength(1);
    expect(lost[0]).toBeInstanceOf(UnitUnavailableError);
    expect(await countDoubleBookedNights()).toBe(0);
    // Whoever won, the two stays now meet without a gap and without sharing a night.
    const rows = await allocationRows({ activeOnly: true });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.startsOn).toBe(day(10));
    expect(rows[0]?.endsOn).toBe(rows[1]?.startsOn);
    expect(rows[1]?.endsOn).toBe(day(15));
  });

  it('converts an enquiry once when two people press the button together', async () => {
    const enquiry = await createEnquiry(
      {
        guest: guest(1),
        checkIn: day(20),
        checkOut: day(22),
        adults: 2,
        consent: true,
      },
      VISITOR,
    );
    const results = await Promise.allSettled([
      convertEnquiryToReservation(
        enquiry.id,
        { unitIds: [villa('villa-1')], status: 'confirmed' },
        SYSTEM,
      ),
      convertEnquiryToReservation(
        enquiry.id,
        { unitIds: [villa('villa-2')], status: 'confirmed' },
        SYSTEM,
      ),
    ]);
    const { won, lost } = split(results);
    expect(won).toHaveLength(1);
    expect(lost[0]).toMatchObject({ kind: 'invalid_transition', from: 'converted' });
    expect(await tableCount('reservations')).toBe(1);
    expect(await tableCount('stay_allocations')).toBe(1);
  });
});

describe('simultaneous requests from the same guest', () => {
  it('creates one guest record however many arrive together', async () => {
    const details = guest(7);
    const results = await Promise.all(
      Array.from({ length: 16 }, () => findOrCreateGuest(details, SYSTEM)),
    );
    expect(new Set(results.map((result) => result.guest.id)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await tableCount('guests')).toBe(1);
  });

  it('attaches simultaneous reservations on different units to one guest', async () => {
    const results = await Promise.allSettled(
      CODES.map((code) => createReservation(stay([code], 10, 12, 3), SYSTEM)),
    );
    const { won, lost } = split(results);
    expect(lost).toEqual([]);
    expect(new Set(won.map((reservation) => reservation.guest.id)).size).toBe(1);
    expect(await tableCount('guests')).toBe(1);
  });

  it('keeps one guest when the same phone arrives with and without an email', async () => {
    const withEmail = guest(9);
    const phoneOnly: GuestInput = { fullName: withEmail.fullName, phone: withEmail.phone };
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        findOrCreateGuest(index % 2 === 0 ? withEmail : phoneOnly, SYSTEM),
      ),
    );
    expect(new Set(results.map((result) => result.guest.id)).size).toBe(1);
    expect(await tableCount('guests')).toBe(1);
  });
});
