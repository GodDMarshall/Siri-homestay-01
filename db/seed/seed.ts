// Base data every installation starts with. Safe to run on every start: it only
// adds what is missing and never changes or restores a row that already exists.
//
// Two rules, so that the owner's own edits always win:
//   * The property and the booking channels are looked up by their fixed codes
//     and added when absent. Code depends on them being there.
//   * The room type, the five villas and the two draft rates are created once,
//     together with the property. After that they belong to the owner: renaming
//     or removing one in the dashboard is not undone by the next start.
//
// Nothing about real bookings was supplied, so no guests, enquiries,
// reservations or blocks are created. The calendar starts empty.
import type postgres from 'postgres';

const PROPERTY_SLUG = 'siri-homestay';
const PROPERTY_NAME = 'Siri Homestay';

const VILLA_COUNT = 5;

// Airbnb and MakeMyTrip are rows only: Phase 1 has no connection to either.
const CHANNELS = [
  { code: 'direct_website', name: 'Website', kind: 'direct', connection_status: 'not_applicable' },
  { code: 'phone', name: 'Phone', kind: 'offline', connection_status: 'not_applicable' },
  { code: 'whatsapp', name: 'WhatsApp', kind: 'offline', connection_status: 'not_applicable' },
  { code: 'walk_in', name: 'Walk-in', kind: 'offline', connection_status: 'not_applicable' },
  { code: 'airbnb', name: 'Airbnb', kind: 'ota', connection_status: 'not_connected' },
  { code: 'makemytrip', name: 'MakeMyTrip', kind: 'ota', connection_status: 'not_connected' },
  { code: 'other', name: 'Other', kind: 'offline', connection_status: 'not_applicable' },
];

// The only tariffs the client has ever published, on the Packages page of
// sirihomestay.in (last edited November 2022). docs/source/PROPERTY_FACTS.md
// gives them status C: kept for the owner's reference, never shown to guests.
const SOURCE_NOTE_SUFFIX =
  'The page priced it per day and did not say what the price covers. ' +
  'Draft only: confirm the current tariff with the owner before publishing.';

const DRAFT_RATE_PLANS = [
  {
    name: 'Weekend and long weekend, twin sharing',
    basis: 'per_unit_per_night',
    amount_minor: 600_000,
    conditions: 'Weekends and long weekends. Two guests sharing.',
    source_note:
      'From the Packages page of sirihomestay.in, last edited November 2022: ' +
      '"Twin sharing – Rs. 6000/day". Recorded here per unit per night. ' +
      SOURCE_NOTE_SUFFIX,
  },
  {
    name: 'Weekend and long weekend, multiple sharing',
    basis: 'per_person_per_night',
    amount_minor: 250_000,
    conditions: 'Weekends and long weekends. Bigger groups, several guests sharing.',
    source_note:
      'From the Packages page of sirihomestay.in, last edited November 2022: ' +
      '"Multiple sharing, bigger groups- Rs. 2500/person/day". ' +
      SOURCE_NOTE_SUFFIX,
  },
];

async function seedInventoryAndDraftRates(
  tx: postgres.TransactionSql,
  propertyId: string,
): Promise<void> {
  const roomTypes = await tx<{ id: string }[]>`
    insert into app.room_types
      (property_id, code, name, summary, base_occupancy, max_occupancy, is_published, sort_order)
    values
      (${propertyId}, 'villa', 'Villa', null, null, null, true, 1)
    returning id
  `;
  const roomType = roomTypes[0];
  if (!roomType) {
    throw new Error('The "villa" room type was not created.');
  }

  const units = Array.from({ length: VILLA_COUNT }, (_, index) => ({
    property_id: propertyId,
    room_type_id: roomType.id,
    code: `villa-${index + 1}`,
    name: `Villa ${index + 1}`,
    status: 'active',
    sort_order: index + 1,
  }));
  await tx`
    insert into app.units
      ${tx(units, 'property_id', 'room_type_id', 'code', 'name', 'status', 'sort_order')}
  `;

  const ratePlans = DRAFT_RATE_PLANS.map((plan) => ({
    ...plan,
    property_id: propertyId,
    currency: 'INR',
    is_published: false,
  }));
  await tx`
    insert into app.rate_plans
      ${tx(
        ratePlans,
        'property_id',
        'name',
        'basis',
        'amount_minor',
        'currency',
        'conditions',
        'source_note',
        'is_published',
      )}
  `;
}

export async function seedBaseData(sql: postgres.Sql): Promise<void> {
  await sql.begin(async (tx) => {
    // Check-in and check-out times stay null: the owner has not confirmed them.
    const created = await tx<{ id: string }[]>`
      insert into app.properties
        (slug, name, timezone, currency, check_in_time, check_out_time, min_nights, max_nights,
         booking_window_days, max_guests_per_enquiry, public_availability)
      values
        (${PROPERTY_SLUG}, ${PROPERTY_NAME}, 'Asia/Kolkata', 'INR', null, null, 1, 30, 365, 40,
         false)
      on conflict (slug) do nothing
      returning id
    `;
    const newProperty = created[0];
    if (newProperty) {
      await seedInventoryAndDraftRates(tx, newProperty.id);
    }

    await tx`
      insert into app.channels ${tx(CHANNELS, 'code', 'name', 'kind', 'connection_status')}
      on conflict (code) do nothing
    `;
  });
}
