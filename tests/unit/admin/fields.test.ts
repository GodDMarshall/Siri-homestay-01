import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  MAX_AMOUNT_MINOR,
  formCheckbox,
  formChoice,
  formDate,
  formId,
  formOptionalChoice,
  formOptionalDate,
  formOptionalId,
  formOptionalRupees,
  formOptionalText,
  formOptionalWholeNumber,
  formRupees,
  formText,
  formUnitIds,
  formWholeNumber,
  rupeesToMinor,
} from '@/lib/admin/fields';
import { issuesToFieldErrors } from '@/lib/booking/validation';

const ID_A = '0b0f3b52-9a59-4d0e-8c0b-0d6b1b6b3a01';
const ID_B = '0b0f3b52-9a59-4d0e-8c0b-0d6b1b6b3a02';

function messageOf(schema: z.ZodType, value: unknown): string {
  const result = z.object({ field: schema }).safeParse(value === undefined ? {} : { field: value });
  if (result.success) return '';
  return issuesToFieldErrors(result.error.issues).fieldErrors.field?.[0] ?? '(form error)';
}

function valueOfField<T>(schema: z.ZodType<T>, value: unknown): T {
  return z.object({ field: schema }).parse(value === undefined ? {} : { field: value }).field;
}

describe('text', () => {
  it('trims, and words a missing or too short value for its field', () => {
    const name = formText({ label: 'a name', min: 2, max: 10 });
    expect(valueOfField(name, '  Asha  ')).toBe('Asha');
    expect(messageOf(name, undefined)).toBe('Enter a name.');
    expect(messageOf(name, '   ')).toBe('Enter a name.');
    expect(messageOf(name, 'A')).toBe('Enter a name (at least 2 characters).');
    expect(messageOf(name, 'A very long name')).toBe('Keep a name to 10 characters or fewer.');
  });

  it('optional text comes out as null when left empty', () => {
    const notes = formOptionalText({ label: 'the notes', max: 20 });
    expect(valueOfField(notes, undefined)).toBeNull();
    expect(valueOfField(notes, '   ')).toBeNull();
    expect(valueOfField(notes, ' hello ')).toBe('hello');
    expect(messageOf(notes, 'x'.repeat(21))).toBe('Keep the notes to 20 characters or fewer.');
  });
});

describe('whole numbers', () => {
  const adults = formWholeNumber({ label: 'the number of adults', min: 1, max: 40 });

  it('turns the text of a number field into a real number', () => {
    expect(valueOfField(adults, '2')).toBe(2);
    expect(valueOfField(adults, ' 12 ')).toBe(12);
  });

  it('refuses blanks, fractions, words and other spellings of numbers', () => {
    const invalid = 'Enter the number of adults as a whole number.';
    expect(messageOf(adults, undefined)).toBe(invalid);
    expect(messageOf(adults, '')).toBe(invalid);
    expect(messageOf(adults, '2.5')).toBe(invalid);
    expect(messageOf(adults, 'two')).toBe(invalid);
    expect(messageOf(adults, '1e1')).toBe(invalid);
    expect(messageOf(adults, '0x10')).toBe(invalid);
    expect(messageOf(adults, '0')).toBe('The number of adults must be at least 1.');
    expect(messageOf(adults, '41')).toBe('The number of adults must be 40 or fewer.');
  });

  it('the optional kind gives null for an empty field and still checks a filled one', () => {
    const children = formOptionalWholeNumber({ label: 'the number of children', min: 0, max: 20 });
    expect(valueOfField(children, '')).toBeNull();
    expect(valueOfField(children, undefined)).toBeNull();
    expect(valueOfField(children, '3')).toBe(3);
    expect(messageOf(children, 'x')).toBe('Enter the number of children as a whole number.');
  });
});

describe('dates', () => {
  it('accepts a real calendar day and nothing else', () => {
    const arrival = formDate('the arrival date');
    expect(valueOfField(arrival, '2027-02-14')).toBe('2027-02-14');
    expect(messageOf(arrival, undefined)).toBe('Choose the arrival date.');
    expect(messageOf(arrival, '')).toBe('Choose the arrival date.');
    expect(messageOf(arrival, '2027-02-30')).toMatch(/real date/);
    expect(messageOf(arrival, '14/02/2027')).toMatch(/real date/);
  });

  it('the optional kind gives null for an empty field', () => {
    const until = formOptionalDate('the last day');
    expect(valueOfField(until, '')).toBeNull();
    expect(valueOfField(until, undefined)).toBeNull();
    expect(valueOfField(until, '2027-03-01')).toBe('2027-03-01');
    expect(messageOf(until, 'tomorrow')).toMatch(/real date/);
  });
});

describe('ids', () => {
  it('accepts a UUID, lower-cases it, and refuses anything else', () => {
    const id = formId('the booking');
    expect(valueOfField(id, ID_A.toUpperCase())).toBe(ID_A);
    expect(messageOf(id, undefined)).toBe('Choose the booking.');
    expect(messageOf(id, '42')).toBe('Choose the booking.');
    expect(messageOf(id, `${ID_A}; drop table`)).toBe('Choose the booking.');
  });

  it('the optional kind gives null for an empty field', () => {
    const id = formOptionalId('a villa type');
    expect(valueOfField(id, '')).toBeNull();
    expect(valueOfField(id, ID_A)).toBe(ID_A);
    expect(messageOf(id, 'nope')).toBe('Choose a villa type.');
  });

  it('reads ticked villas as a list, whether one or several were ticked', () => {
    const villas = formUnitIds();
    expect(valueOfField(villas, ID_A)).toEqual([ID_A]);
    expect(valueOfField(villas, [ID_A, ID_B])).toEqual([ID_A, ID_B]);
    expect(messageOf(villas, undefined)).toBe('Choose at least one villa.');
    expect(messageOf(villas, [ID_A, ID_A])).toBe('The same villa was chosen twice.');
  });
});

describe('choices and checkboxes', () => {
  it('a checkbox is true only when it was ticked', () => {
    const box = formCheckbox();
    expect(valueOfField(box, 'on')).toBe(true);
    expect(valueOfField(box, 'yes')).toBe(true);
    expect(valueOfField(box, undefined)).toBe(false);
    expect(valueOfField(box, '')).toBe(false);
    expect(valueOfField(box, 'off')).toBe(false);
  });

  it('a choice must be one of the values offered', () => {
    const status = formChoice(['tentative', 'confirmed'], 'a status');
    expect(valueOfField(status, 'confirmed')).toBe('confirmed');
    expect(messageOf(status, undefined)).toBe('Choose a status.');
    expect(messageOf(status, 'cancelled')).toBe('Choose a status.');

    const optional = formOptionalChoice(['paid', 'pending'], 'a payment note');
    expect(valueOfField(optional, '')).toBeNull();
    expect(valueOfField(optional, 'paid')).toBe('paid');
    expect(messageOf(optional, 'free')).toBe('Choose a payment note.');
  });
});

describe('rupees', () => {
  it('turns what an owner types into whole paise without fractions', () => {
    expect(rupeesToMinor('12000')).toBe(1_200_000);
    expect(rupeesToMinor('12,000')).toBe(1_200_000);
    expect(rupeesToMinor('1,20,000')).toBe(12_000_000);
    expect(rupeesToMinor('Rs 12,000.50')).toBe(1_200_050);
    expect(rupeesToMinor('Rs. 500')).toBe(50_000);
    expect(rupeesToMinor('₹ 2 500')).toBe(250_000);
    expect(rupeesToMinor('inr 99.9')).toBe(9_990);
    expect(rupeesToMinor('0')).toBe(0);
    // The classic float trap: 19.99 * 100 is 1998.9999999999998.
    expect(rupeesToMinor('19.99')).toBe(1999);
    expect(rupeesToMinor('0.07')).toBe(7);
  });

  it('refuses what is not an amount', () => {
    for (const text of ['', 'abc', '-5', '12.345', '1.2.3', '12k', '1e3', '.50', '12.']) {
      expect(rupeesToMinor(text), text).toBeNull();
    }
  });

  it('as a field: required or optional, with a limit the database can hold', () => {
    const quote = formRupees({ label: 'the amount quoted' });
    expect(valueOfField(quote, '12,500')).toBe(1_250_000);
    expect(messageOf(quote, undefined)).toMatch(/^Enter the amount quoted in rupees/);
    expect(messageOf(quote, 'lots')).toMatch(/^Enter the amount quoted in rupees/);
    expect(messageOf(quote, '99999999999')).toMatch(/too large/);
    expect(valueOfField(quote, String(MAX_AMOUNT_MINOR / 100))).toBe(MAX_AMOUNT_MINOR);

    const optional = formOptionalRupees({ label: 'the amount quoted' });
    expect(valueOfField(optional, '')).toBeNull();
    expect(valueOfField(optional, undefined)).toBeNull();
    expect(valueOfField(optional, '750')).toBe(75_000);
    expect(messageOf(optional, 'x')).toMatch(/in rupees/);
  });
});
