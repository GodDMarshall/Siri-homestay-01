// Demo data FOR AUTOMATED TESTS ONLY. Never run by `npm run dev`, `npm run
// db:seed` or anything that touches a real installation.
//
// Everything here is plainly fictional: guests called "Test Guest One" and so
// on, addresses at example.com, phone numbers in the unassigned +91 00000 range.
// Nothing describes a real booking of the homestay.
//
// The rows are made through the booking services, in one transaction, so they
// obey every rule a real booking does: references, allocations, statuses and
// audit entries are all consistent. All dates are relative to the day it runs
// (today at the property), so the data always looks current:
//
//   villa-1   confirmed stay from the converted enquiry (+14 to +16);
//             a hand-entered MakeMyTrip booking (+45 to +50)
//   villa-2   guest in house (-1 to +2); a cancelled stay (+30 to +33)
//   villa-3   checked out this morning (-3 to today), next guest arrives today
//             (today to +2): a back-to-back pair
//   villa-4   tentative two-villa stay (+7 to +9); block (+40 to +42)
//   villa-5   no-show (-2 to today); the same tentative stay (+7 to +9);
//             block (+18 to +21)
//
// It needs the base data (seedBaseData) and an otherwise empty calendar, and it
// refuses to run twice. Run it under a loader that resolves the "@/..." paths
// and the "server-only" marker: Vitest does; with tsx, pass
// `--conditions=react-server`.
import type postgres from 'postgres';
import type { Actor } from '@/lib/audit';
import {
  cancelReservationInTx,
  convertEnquiryToReservationInTx,
  createBlockInTx,
  createEnquiryInTx,
  createReservationInTx,
  getProperty,
  listUnits,
  setEnquiryStatusInTx,
  setReservationStatusInTx,
  addEnquiryNoteInTx,
  type CreateEnquiryInput,
  type CreateReservationInput,
  type GuestInput,
} from '@/lib/booking';
import { addDays, todayInTimeZone } from '@/lib/dates';

const OWNER: Actor = { kind: 'system', label: 'Demo data' };
const VISITOR: Actor = { kind: 'public', label: 'Website visitor (demo data)' };

const MARKER_EMAIL = 'test.guest.one@example.com';

const NUMBER_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** "Test Guest One", test.guest.one@example.com, +91 00000 00001, and so on. */
export function demoGuest(
  index: number,
): Required<Pick<GuestInput, 'fullName' | 'email' | 'phone'>> {
  const word = NUMBER_WORDS[index - 1];
  if (!word) throw new RangeError(`There is no demo guest number ${index}.`);
  return {
    fullName: `Test Guest ${word}`,
    email: `test.guest.${word.toLowerCase()}@example.com`,
    phone: `+91 00000 ${String(index).padStart(5, '0')}`,
  };
}

export interface DemoRecord {
  id: string;
  reference: string;
}

export interface DemoSeedResult {
  /** The day the dates are relative to: today at the property when the seed ran. */
  today: string;
  /** One enquiry in each status. */
  enquiries: {
    new: DemoRecord;
    contacted: DemoRecord;
    converted: DemoRecord;
    declined: DemoRecord;
    spam: DemoRecord;
    closed: DemoRecord;
  };
  reservations: {
    /** Guest in house: villa-2, yesterday to the day after tomorrow. */
    checkedIn: DemoRecord;
    /** Left this morning: villa-3, three nights ending today. */
    checkedOut: DemoRecord;
    /** Arrives today on villa-3, straight after the departure. Confirmed. */
    arrivingToday: DemoRecord;
    /** Tentative, two villas (villa-4 and villa-5), +7 to +9. */
    tentative: DemoRecord;
    /** Confirmed, made from the converted enquiry: villa-1, +14 to +16. */
    fromEnquiry: DemoRecord;
    /** Cancelled: villa-2, +30 to +33. Its nights are free. */
    cancelled: DemoRecord;
    /** No-show: villa-5, -2 to today. Its nights are free. */
    noShow: DemoRecord;
    /** Confirmed, entered by hand with source MakeMyTrip: villa-1, +45 to +50. */
    enteredFromOta: DemoRecord;
  };
  /** Two blocks: villa-5 (+18 to +21) and villa-4 (+40 to +42). */
  blocks: { id: string; unitCode: string; startsOn: string; endsOn: string }[];
}

/**
 * Adds fictional guests, enquiries, reservations and blocks for automated
 * tests. All or nothing.
 *
 * @throws Error when demo data is already present, or when the five seeded
 * villas are not all there and in service.
 * @throws UnitUnavailableError when the calendar already holds something in the way.
 */
export async function seedDemoData(sql: postgres.Sql): Promise<DemoSeedResult> {
  const result = await sql.begin(async (tx): Promise<DemoSeedResult> => {
    const existing = await tx`
      select 1 from app.guests where email_normalised = ${MARKER_EMAIL} limit 1
    `;
    if (existing.length > 0) {
      throw new Error(
        'Demo data is already present. Empty the booking tables first (docs/DATABASE.md, section 12), then seed again.',
      );
    }

    const property = await getProperty(tx);
    const today = todayInTimeZone(property.timezone);
    const on = (offset: number) => addDays(today, offset);

    const units = await listUnits({ status: 'active' }, tx);
    const villa = (number: number): string => {
      const unit = units.find((candidate) => candidate.code === `villa-${number}`);
      if (!unit) {
        throw new Error(`Demo data needs villa-${number} to exist and be in service.`);
      }
      return unit.id;
    };

    const enquire = async (
      guest: number,
      from: number,
      to: number,
      extra: Partial<CreateEnquiryInput> = {},
    ) =>
      createEnquiryInTx(
        tx,
        {
          guest: demoGuest(guest),
          checkIn: on(from),
          checkOut: on(to),
          adults: 2,
          consent: true,
          userAgent: 'Demo data',
          ...extra,
        },
        VISITOR,
      );

    const reserve = async (
      guest: number,
      villas: number[],
      from: number,
      to: number,
      extra: Partial<CreateReservationInput> = {},
    ) =>
      createReservationInTx(
        tx,
        {
          guest: demoGuest(guest),
          unitIds: villas.map(villa),
          checkIn: on(from),
          checkOut: on(to),
          adults: 2,
          channelCode: 'phone',
          status: 'confirmed',
          ...extra,
        },
        OWNER,
      );

    // --- Enquiries: one in each status -------------------------------------
    const enquiryNew = await enquire(1, 10, 12, {
      preferredRoom: 'timber-room',
      message: 'Demo enquiry: two of us for a weekend. Is breakfast included?',
    });

    const enquiryContacted = await enquire(2, 20, 23, {
      adults: 4,
      children: 2,
      unitsRequested: 2,
      message: 'Demo enquiry: a family of six, two villas if possible.',
    });
    await setEnquiryStatusInTx(tx, enquiryContacted.id, 'contacted', OWNER);
    await addEnquiryNoteInTx(
      tx,
      enquiryContacted.id,
      'Demo note: phoned back, waiting for them to confirm the dates.',
      OWNER,
    );

    const enquiryConverted = await enquire(3, 14, 16, { preferredRoom: 'garden-room' });
    await setEnquiryStatusInTx(tx, enquiryConverted.id, 'contacted', OWNER);
    const converted = await convertEnquiryToReservationInTx(
      tx,
      enquiryConverted.id,
      { unitIds: [villa(1)], status: 'confirmed', notes: 'Demo reservation made from an enquiry.' },
      OWNER,
    );

    const enquiryDeclined = await enquire(4, 25, 27, {
      adults: 12,
      unitsRequested: 5,
      message: 'Demo enquiry: a group of twelve for all five villas.',
    });
    await setEnquiryStatusInTx(tx, enquiryDeclined.id, 'declined', OWNER);

    const enquirySpam = await enquire(8, 3, 4, {
      message: 'Demo enquiry marked as spam.',
    });
    await setEnquiryStatusInTx(tx, enquirySpam.id, 'spam', OWNER);

    const enquiryClosed = await enquire(5, 35, 37, {
      message: 'Demo enquiry: closed after the guest chose other dates.',
    });
    await setEnquiryStatusInTx(tx, enquiryClosed.id, 'contacted', OWNER);
    await setEnquiryStatusInTx(tx, enquiryClosed.id, 'closed', OWNER);

    // Spread the enquiries over the last days, so lists have a natural order.
    const ages: [string, number][] = [
      [enquiryNew.id, 2],
      [enquiryContacted.id, 26],
      [enquiryConverted.id, 74],
      [enquiryDeclined.id, 120],
      [enquirySpam.id, 150],
      [enquiryClosed.id, 220],
    ];
    for (const [id, hoursAgo] of ages) {
      await tx`
        update app.enquiries
        set created_at = now() - make_interval(hours => ${hoursAgo}),
            consent_at = now() - make_interval(hours => ${hoursAgo})
        where id = ${id}
      `;
    }

    // --- Reservations in different states ----------------------------------
    const checkedIn = await reserve(4, [2], -1, 2, { adults: 2, children: 1 });
    await setReservationStatusInTx(tx, checkedIn.id, { status: 'checked_in' }, OWNER);

    const checkedOut = await reserve(5, [3], -3, 0, { channelCode: 'walk_in' });
    await setReservationStatusInTx(tx, checkedOut.id, { status: 'checked_in' }, OWNER);
    await setReservationStatusInTx(tx, checkedOut.id, { status: 'checked_out' }, OWNER);

    const arrivingToday = await reserve(6, [3], 0, 2, {
      channelCode: 'whatsapp',
      quotedTotalMinor: 1_200_000,
      paymentStatus: 'pending',
    });

    const tentative = await reserve(7, [4, 5], 7, 9, {
      status: 'tentative',
      adults: 6,
      children: 2,
      notes: 'Demo reservation: waiting for the guest to confirm.',
    });

    const cancelled = await reserve(2, [2], 30, 33);
    await cancelReservationInTx(
      tx,
      cancelled.id,
      { reason: 'Demo cancellation: the guest changed plans' },
      OWNER,
    );

    const noShow = await reserve(9, [5], -2, 0);
    await setReservationStatusInTx(tx, noShow.id, { status: 'no_show' }, OWNER);

    // A booking the guest made on MakeMyTrip and the owner typed in by hand.
    // It records where the booking came from; it does not connect anything.
    const enteredFromOta = await reserve(1, [1], 45, 50, {
      channelCode: 'makemytrip',
      externalReference: 'DEMO-MMT-0001',
      adults: 4,
    });

    // --- Blocks -------------------------------------------------------------
    const maintenance = await createBlockInTx(
      tx,
      {
        unitIds: [villa(5)],
        startsOn: on(18),
        endsOn: on(21),
        reason: 'Demo block: maintenance',
      },
      OWNER,
    );
    const familyUse = await createBlockInTx(
      tx,
      {
        unitIds: [villa(4)],
        startsOn: on(40),
        endsOn: on(42),
        reason: 'Demo block: kept for the family',
      },
      OWNER,
    );

    const record = (item: DemoRecord): DemoRecord => ({ id: item.id, reference: item.reference });
    return {
      today,
      enquiries: {
        new: record(enquiryNew),
        contacted: record(enquiryContacted),
        converted: record(enquiryConverted),
        declined: record(enquiryDeclined),
        spam: record(enquirySpam),
        closed: record(enquiryClosed),
      },
      reservations: {
        checkedIn: record(checkedIn),
        checkedOut: record(checkedOut),
        arrivingToday: record(arrivingToday),
        tentative: record(tentative),
        fromEnquiry: record(converted.reservation),
        cancelled: record(cancelled),
        noShow: record(noShow),
        enteredFromOta: record(enteredFromOta),
      },
      blocks: [...maintenance, ...familyUse].map((block) => ({
        id: block.id,
        unitCode: block.unit.code,
        startsOn: block.startsOn,
        endsOn: block.endsOn,
      })),
    };
  });
  return result as DemoSeedResult;
}
