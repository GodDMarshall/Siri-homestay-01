import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createEnquiry,
  createReservation,
  getEnquiryByReference,
  isReference,
  REFERENCE_ALPHABET,
  withTransaction,
} from '@/lib/booking';
import { withUniqueReference } from '@/lib/booking/references';
import { db } from '@/lib/db';
import {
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

/** A generator that hands out the given references in turn and counts its calls. */
function sequence(references: string[]) {
  let calls = 0;
  const generate = () => {
    const reference = references[Math.min(calls, references.length - 1)];
    calls += 1;
    if (!reference) throw new Error('The test sequence is empty.');
    return reference;
  };
  return { generate, calls: () => calls };
}

/** Inserts a bare enquiry row with the reference it is given. */
async function insertEnquiry(sp: postgres.TransactionSql, reference: string, guestId: string) {
  const rows = await sp<{ id: string }[]>`
    insert into app.enquiries
      (reference, property_id, guest_id, check_in, check_out, adults, source_channel_id,
       consent_at)
    select ${reference}, p.id, ${guestId}, ${day(5)}, ${day(6)}, 2, c.id, now()
    from app.properties p, app.channels c
    where p.slug = 'siri-homestay' and c.code = 'direct_website'
    returning id
  `;
  return rows[0]?.id ?? '';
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

describe('references given out by the services', () => {
  it('are unique and well-formed across many enquiries', async () => {
    const total = 120;
    const references: string[] = [];
    for (let start = 0; start < total; start += 12) {
      const batch = await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          createEnquiry(
            {
              guest: {
                fullName: `Test Guest Number ${start + index}`,
                email: `test.guest.${start + index}@example.com`,
              },
              checkIn: day(3),
              checkOut: day(5),
              adults: 2,
              consent: true,
            },
            VISITOR,
          ),
        ),
      );
      references.push(...batch.map((enquiry) => enquiry.reference));
    }

    expect(references).toHaveLength(total);
    expect(new Set(references).size).toBe(total);
    for (const reference of references) {
      expect(reference).toMatch(/^SH-[2-9A-HJKMNP-TV-Z]{6}$/);
      expect(isReference(reference, 'enquiry')).toBe(true);
      expect([...reference.slice(3)].every((symbol) => REFERENCE_ALPHABET.includes(symbol))).toBe(
        true,
      );
    }
    expect(await tableCount('enquiries')).toBe(total);
  });

  it('are unique and well-formed across many reservations', async () => {
    const references: string[] = [];
    for (let index = 0; index < 40; index += 1) {
      const reservation = await createReservation(
        {
          guest: testGuest(1),
          unitIds: [villas[`villa-${(index % 5) + 1}`] ?? ''],
          checkIn: day(Math.floor(index / 5) * 2),
          checkOut: day(Math.floor(index / 5) * 2 + 2),
          adults: 2,
          channelCode: 'phone',
        },
        SYSTEM,
      );
      references.push(reservation.reference);
    }
    expect(new Set(references).size).toBe(40);
    for (const reference of references) {
      expect(reference).toMatch(/^SR-[2-9A-HJKMNP-TV-Z]{6}$/);
      expect(isReference(reference, 'reservation')).toBe(true);
    }
  });

  it('use the two prefixes for the two kinds of record, never mixed', async () => {
    const enquiry = await createEnquiry(
      { guest: testGuest(1), checkIn: day(3), checkOut: day(5), adults: 2, consent: true },
      VISITOR,
    );
    const reservation = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villas['villa-1'] ?? ''],
        checkIn: day(3),
        checkOut: day(5),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    expect(enquiry.reference.startsWith('SH-')).toBe(true);
    expect(reservation.reference.startsWith('SR-')).toBe(true);
    // The database agrees: each table accepts only its own prefix.
    await expect(
      db()`update app.enquiries set reference = ${reservation.reference} where id = ${enquiry.id}`,
    ).rejects.toMatchObject({ code: '23514', constraint_name: 'enquiries_reference_format' });
  });
});

describe('retrying when a reference is already taken', () => {
  it('tries another reference and leaves the transaction usable', async () => {
    const existing = await createEnquiry(
      { guest: testGuest(1), checkIn: day(3), checkOut: day(5), adults: 2, consent: true },
      VISITOR,
    );
    const taken = existing.reference;
    const fresh = 'SH-222222';
    const source = sequence([taken, taken, fresh]);

    const result = await withTransaction(async (tx) => {
      const id = await withUniqueReference(
        tx,
        'enquiry',
        (reference, sp) => insertEnquiry(sp, reference, existing.guestId),
        { generate: source.generate },
      );
      // The transaction survived two unique violations and still accepts work.
      await tx`update app.enquiries set message = 'Third time lucky' where id = ${id}`;
      return id;
    });

    expect(source.calls()).toBe(3);
    const saved = await getEnquiryByReference(fresh);
    expect(saved.id).toBe(result);
    expect(saved.message).toBe('Third time lucky');
    expect(await tableCount('enquiries')).toBe(2);
  });

  it('gives up after the allowed number of attempts and saves nothing', async () => {
    const existing = await createEnquiry(
      { guest: testGuest(1), checkIn: day(3), checkOut: day(5), adults: 2, consent: true },
      VISITOR,
    );
    const source = sequence([existing.reference]);

    const error = await withTransaction((tx) =>
      withUniqueReference(
        tx,
        'enquiry',
        (reference, sp) => insertEnquiry(sp, reference, existing.guestId),
        { generate: source.generate, maxAttempts: 4 },
      ),
    ).catch((reason: unknown) => reason);

    expect(source.calls()).toBe(4);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('unused enquiry reference in 4 attempts');
    expect((error as Error).cause).toMatchObject({
      code: '23505',
      constraint_name: 'enquiries_reference_key',
    });
    expect(await tableCount('enquiries')).toBe(1);
  });

  it('does not retry on any other error', async () => {
    const existing = await createEnquiry(
      { guest: testGuest(1), checkIn: day(3), checkOut: day(5), adults: 2, consent: true },
      VISITOR,
    );
    // Lower-case breaks the format check, which is not a taken reference.
    const source = sequence(['SH-abcdef', 'SH-333333']);
    const error = await withTransaction((tx) =>
      withUniqueReference(
        tx,
        'enquiry',
        (reference, sp) => insertEnquiry(sp, reference, existing.guestId),
        { generate: source.generate },
      ),
    ).catch((reason: unknown) => reason);

    expect(source.calls()).toBe(1);
    expect(error).toBeInstanceOf(postgres.PostgresError);
    expect(error).toMatchObject({ code: '23514', constraint_name: 'enquiries_reference_format' });
    expect(await tableCount('enquiries')).toBe(1);
  });

  it('retries for reservations too', async () => {
    const existing = await createReservation(
      {
        guest: testGuest(1),
        unitIds: [villas['villa-1'] ?? ''],
        checkIn: day(3),
        checkOut: day(5),
        adults: 2,
        channelCode: 'phone',
      },
      SYSTEM,
    );
    const source = sequence([existing.reference, 'SR-444444']);
    const reference = await withTransaction((tx) =>
      withUniqueReference(
        tx,
        'reservation',
        async (candidate, sp) => {
          await sp`
            insert into app.reservations
              (reference, property_id, guest_id, check_in, check_out, adults, source_channel_id)
            select ${candidate}, r.property_id, r.guest_id, ${day(20)}, ${day(21)}, 1,
                   r.source_channel_id
            from app.reservations r
            where r.id = ${existing.id}
          `;
          return candidate;
        },
        { generate: source.generate },
      ),
    );
    expect(reference).toBe('SR-444444');
    expect(source.calls()).toBe(2);
    expect(await tableCount('reservations')).toBe(2);
  });
});
