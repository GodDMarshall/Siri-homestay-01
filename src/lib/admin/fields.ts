// Zod building blocks for the fields of a dashboard form. A posted form holds
// only strings; these turn each one into the value the booking core expects (a
// real number, a calendar date, an id, a yes or no) and word every refusal so
// it can be shown under the field.
//
//   const schema = z.object({
//     id: formId('the booking'),
//     checkIn: formDate('the arrival date'),
//     adults: formWholeNumber({ label: 'the number of adults', min: 1, max: 40 }),
//     quote: formOptionalRupees({ label: 'the amount quoted' }),
//     notes: formOptionalText({ label: 'the notes', max: 4000 }),
//   });
//
// Labels are written to follow "Enter ..." or "Choose ...": "a name", "the
// arrival date". Pure: usable in unit tests and, if ever needed, in the browser.

import { z } from 'zod';
import {
  calendarDate,
  optionalText,
  recordId,
  requiredText,
  unitIdList,
  wholeNumber,
} from '@/lib/booking/validation';

function isBlank(value: unknown): boolean {
  return (
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
  );
}

/** One value where a field was posted twice by mistake. */
function single(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

/** A required line of text, trimmed. */
export function formText(options: { label: string; min?: number; max: number }) {
  return z.preprocess((value) => single(value) ?? '', requiredText(options));
}

/** Optional text: left empty it comes out as null. */
export function formOptionalText(options: { label: string; max: number }) {
  return z.preprocess(single, optionalText(options));
}

function toNumber(value: unknown): unknown {
  const one = single(value);
  if (isBlank(one)) return undefined;
  if (typeof one !== 'string') return one;
  const text = one.trim();
  // Number('0x10') and Number('1e3') are numbers too; a form field means digits.
  return /^-?\d+$/.test(text) ? Number(text) : Number.NaN;
}

interface NumberOptions {
  label: string;
  min: number;
  max: number;
  tooSmall?: string;
  tooBig?: string;
}

/** A required whole number within limits, from the text of a number field. */
export function formWholeNumber(options: NumberOptions) {
  return z.preprocess(toNumber, wholeNumber(options));
}

/** An optional whole number: left empty it comes out as null. */
export function formOptionalWholeNumber(options: NumberOptions) {
  return z.preprocess(
    (value) => (isBlank(single(value)) ? null : toNumber(value)),
    wholeNumber(options).nullable(),
  );
}

/** A required calendar day, 'YYYY-MM-DD', as a date field posts it. */
export function formDate(label: string) {
  return z.preprocess((value) => single(value) ?? '', calendarDate(label));
}

/** An optional calendar day: left empty it comes out as null. */
export function formOptionalDate(label: string) {
  return z.preprocess(
    (value) => (isBlank(single(value)) ? null : single(value)),
    calendarDate(label).nullable(),
  );
}

/** The id of a record (a UUID), usually from a hidden field or a select. */
export function formId(label: string) {
  return z.preprocess((value) => single(value) ?? '', recordId(label));
}

/** An optional record id: left empty it comes out as null. */
export function formOptionalId(label: string) {
  return z.preprocess(
    (value) => (isBlank(single(value)) ? null : single(value)),
    recordId(label).nullable(),
  );
}

function toList(value: unknown): unknown {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** The villas ticked in a set of checkboxes that share one name: 1 to 20 distinct ids. */
export function formUnitIds() {
  return z.preprocess(toList, unitIdList());
}

/** A checkbox: true when it was ticked. */
export function formCheckbox() {
  return z.preprocess((value) => {
    const one = single(value);
    return one === 'on' || one === 'true' || one === 'yes' || one === '1';
  }, z.boolean());
}

/** One of a fixed set of values, from a select or a group of radio buttons. */
export function formChoice<const Values extends readonly [string, ...string[]]>(
  values: Values,
  label: string,
) {
  return z.preprocess(
    (value) => single(value) ?? '',
    z.enum(values, { error: `Choose ${label}.` }),
  );
}

/** As `formChoice`, and left empty it comes out as null. */
export function formOptionalChoice<const Values extends readonly [string, ...string[]]>(
  values: Values,
  label: string,
) {
  return z.preprocess(
    (value) => (isBlank(single(value)) ? null : single(value)),
    z.enum(values, { error: `Choose ${label}.` }).nullable(),
  );
}

/** The largest amount a money column holds: Rs 2,00,00,000 (docs/DATABASE.md, section 2). */
export const MAX_AMOUNT_MINOR = 2_000_000_000;

/**
 * Rupees as typed ("12000", "12,000", "Rs 12,000.50") to whole paise, without
 * ever passing through a fraction. Returns null for text that is not an amount.
 */
export function rupeesToMinor(text: string): number | null {
  const cleaned = text
    .trim()
    .replace(/^(?:rs\.?|inr|₹)\s*/i, '')
    .replace(/[,\s]/g, '');
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const rupees = Number(match[1]);
  const paise = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = rupees * 100 + paise;
  return Number.isSafeInteger(minor) ? minor : null;
}

function rupees(options: { label: string; maxMinor?: number }) {
  const max = options.maxMinor ?? MAX_AMOUNT_MINOR;
  return z
    .string({ error: `Enter ${options.label} in rupees.` })
    .transform((text, context) => {
      const minor = rupeesToMinor(text);
      if (minor === null) {
        context.addIssue({
          code: 'custom',
          message: `Enter ${options.label} in rupees, using digits only, for example 12000.`,
        });
        return z.NEVER;
      }
      if (minor > max) {
        context.addIssue({
          code: 'custom',
          message: `That amount is too large to record. Check ${options.label}.`,
        });
        return z.NEVER;
      }
      return minor;
    });
}

/** A required amount in rupees, as whole paise. */
export function formRupees(options: { label: string; maxMinor?: number }) {
  return z.preprocess((value) => single(value) ?? '', rupees(options));
}

/** An optional amount in rupees, as whole paise: left empty it comes out as null. */
export function formOptionalRupees(options: { label: string; maxMinor?: number }) {
  return z.preprocess(
    (value) => (isBlank(single(value)) ? null : single(value)),
    rupees(options).nullable(),
  );
}
