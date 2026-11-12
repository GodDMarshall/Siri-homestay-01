import 'server-only';
import { z } from 'zod';
import { recordAudit, type Actor } from '@/lib/audit';
import { db } from '@/lib/db';
import { NotFoundError, ValidationError } from './errors';
import { atomic, cleanIpHash, withTransaction, type Db, type Tx } from './sql';
import type { Property } from './types';
import { optionalEmail, optionalPhone, parseInput, wholeNumber } from './validation';

// The homestay and its booking settings. Phase 1 has exactly one property row,
// created by the base seed; every service reads its limits from here.

export const PROPERTY_SLUG = 'siri-homestay';

async function selectProperty(sql: Db, forUpdate: boolean): Promise<Property | null> {
  const rows = await sql<Property[]>`
    select
      p.id,
      p.slug,
      p.name,
      p.timezone,
      p.currency,
      to_char(p.check_in_time, 'HH24:MI') as "checkInTime",
      to_char(p.check_out_time, 'HH24:MI') as "checkOutTime",
      p.min_nights as "minNights",
      p.max_nights as "maxNights",
      p.booking_window_days as "bookingWindowDays",
      p.max_guests_per_enquiry as "maxGuestsPerEnquiry",
      p.public_availability as "publicAvailability",
      p.notify_email as "notifyEmail",
      p.contact_phone as "contactPhone",
      p.created_at as "createdAt",
      p.updated_at as "updatedAt"
    from app.properties p
    where p.slug = ${PROPERTY_SLUG}
    ${forUpdate ? sql`for update` : sql``}
  `;
  return rows[0] ?? null;
}

/**
 * The property and its settings.
 * @throws NotFoundError when the base data has not been seeded.
 */
export async function getProperty(sql: Db = db()): Promise<Property> {
  const property = await selectProperty(sql, false);
  if (!property) throw new NotFoundError('property', PROPERTY_SLUG);
  return property;
}

/** What `updatePropertySettings` accepts. Fields left out stay as they are. */
export interface UpdatePropertySettingsInput {
  /** `'HH:MM'`, or null to say the time is not confirmed. */
  checkInTime?: string | null;
  /** `'HH:MM'`, or null to say the time is not confirmed. */
  checkOutTime?: string | null;
  minNights?: number;
  maxNights?: number;
  bookingWindowDays?: number;
  maxGuestsPerEnquiry?: number;
  /** True lets the public site show an availability hint read from real allocations. */
  publicAvailability?: boolean;
  /** Where new-enquiry notifications go; null or blank to clear. */
  notifyEmail?: string | null;
  /** Null or blank to clear. */
  contactPhone?: string | null;
}

const timeOfDay = (label: string) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string({ error: `Enter the ${label} time as HH:MM, for example 13:00.` })
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, `Enter the ${label} time as HH:MM, for example 13:00.`)
      .nullable()
      .optional(),
  );

const settingsSchema = z.object({
  checkInTime: timeOfDay('check-in'),
  checkOutTime: timeOfDay('check-out'),
  minNights: wholeNumber({ label: 'the shortest stay', min: 1, max: 365 }).optional(),
  maxNights: wholeNumber({ label: 'the longest stay', min: 1, max: 365 }).optional(),
  bookingWindowDays: wholeNumber({ label: 'the booking window', min: 1, max: 1095 }).optional(),
  maxGuestsPerEnquiry: wholeNumber({
    label: 'the number of guests per enquiry',
    min: 1,
    max: 500,
  }).optional(),
  publicAvailability: z.boolean({ error: 'Choose yes or no.' }).optional(),
  notifyEmail: z
    .preprocess((value) => (value === null ? '' : value), optionalEmail())
    .transform((value) => value ?? null)
    .optional(),
  contactPhone: z
    .preprocess((value) => (value === null ? '' : value), optionalPhone())
    .transform((value) => value ?? null)
    .optional(),
});

type SettingKey = keyof UpdatePropertySettingsInput;

const COLUMN: Readonly<Record<SettingKey, string>> = {
  checkInTime: 'check_in_time',
  checkOutTime: 'check_out_time',
  minNights: 'min_nights',
  maxNights: 'max_nights',
  bookingWindowDays: 'booking_window_days',
  maxGuestsPerEnquiry: 'max_guests_per_enquiry',
  publicAvailability: 'public_availability',
  notifyEmail: 'notify_email',
  contactPhone: 'contact_phone',
};

const SETTING_KEYS = Object.keys(COLUMN) as SettingKey[];

/**
 * Changes the property's settings inside the caller's transaction.
 * See `updatePropertySettings`.
 */
export const updatePropertySettingsInTx = atomic(async function updatePropertySettingsInTx(
  tx: Tx,
  input: UpdatePropertySettingsInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Property> {
  const hash = cleanIpHash(ipHash);
  const parsed = parseInput(settingsSchema, input) as UpdatePropertySettingsInput;
  // A key that is present but undefined means "leave as it is", like an absent one.
  const raw = input as Readonly<Record<string, unknown>>;
  const given = new Set(SETTING_KEYS.filter((key) => raw[key] !== undefined));

  const current = await selectProperty(tx, true);
  if (!current) throw new NotFoundError('property', PROPERTY_SLUG);

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const columns: Record<string, string | number | boolean | null> = {};
  for (const key of SETTING_KEYS) {
    if (!given.has(key)) continue;
    const value = parsed[key];
    if (value === undefined || value === current[key]) continue;
    before[key] = current[key];
    after[key] = value;
    columns[COLUMN[key]] = value;
  }

  const minNights = parsed.minNights ?? current.minNights;
  const maxNights = parsed.maxNights ?? current.maxNights;
  if (maxNights < minNights) {
    throw ValidationError.forField(
      'maxNights',
      `The longest stay cannot be shorter than the shortest stay (${minNights}).`,
    );
  }

  if (Object.keys(columns).length === 0) return current;

  await tx`
    update app.properties
    set ${tx(columns)}
    where id = ${current.id}
  `;
  await recordAudit(tx, {
    actor,
    action: 'property.update',
    entityType: 'property',
    entityId: current.id,
    summary: `Changed the property settings: ${Object.keys(after).join(', ')}.`,
    before,
    after,
    ipHash: hash,
  });

  const updated = await selectProperty(tx, false);
  if (!updated) throw new NotFoundError('property', PROPERTY_SLUG);
  return updated;
});

/**
 * Changes the property's settings: check-in and check-out times, shortest and
 * longest stay, booking window, guests per enquiry, the public availability
 * switch, the notification address and the contact phone.
 *
 * Only the fields given are changed. Nothing is written, and no audit entry is
 * made, when every value given equals the stored one.
 *
 * @throws ValidationError with messages by field.
 */
export async function updatePropertySettings(
  input: UpdatePropertySettingsInput,
  actor: Actor,
  ipHash?: string | null,
): Promise<Property> {
  return withTransaction((tx) => updatePropertySettingsInTx(tx, input, actor, ipHash));
}
