import { describe, expect, it } from 'vitest';
import { digitsOf, isPlausiblePhone, normaliseEmail, normalisePhone } from '@/lib/booking/contact';

describe('normalisePhone', () => {
  it('turns every way of writing an Indian mobile number into one E.164 form', () => {
    const spellings = [
      '9876543210',
      '98765 43210',
      '98765-43210',
      '(98765) 43210',
      '098765 43210',
      '0 98765 43210',
      '91 98765 43210',
      '919876543210',
      '+919876543210',
      '+91 98765 43210',
      '+91-98765-43210',
      '+91 (0) 98765 43210',
      '(+91) 98765 43210',
      '0091 98765 43210',
      '  +91 98765 43210  ',
      '98765.43210',
    ];
    for (const spelling of spellings) {
      expect(normalisePhone(spelling), spelling).toBe('+919876543210');
    }
  });

  it('accepts mobile numbers of every leading digit in use', () => {
    expect(normalisePhone('6000000000')).toBe('+916000000000');
    expect(normalisePhone('7000000000')).toBe('+917000000000');
    expect(normalisePhone('8000000000')).toBe('+918000000000');
    expect(normalisePhone('9000000000')).toBe('+919000000000');
  });

  it('reads a landline with its STD code as Indian too', () => {
    // Chikkamagaluru (08262) and Bengaluru (080) style numbers.
    expect(normalisePhone('08262 000000')).toBe('+918262000000');
    expect(normalisePhone('8262-000000')).toBe('+918262000000');
    expect(normalisePhone('+91 8262 000000')).toBe('+918262000000');
    expect(normalisePhone('080 0000 0000')).toBe('+918000000000');
    expect(normalisePhone('011-0000-0000')).toBe('+911100000000');
  });

  it('keeps a number that carries its own country code', () => {
    expect(normalisePhone('+44 20 7946 0958')).toBe('+442079460958');
    expect(normalisePhone('+1 (202) 555-0100')).toBe('+12025550100');
    expect(normalisePhone('0044 20 7946 0958')).toBe('+442079460958');
    expect(normalisePhone('+971 50 000 0000')).toBe('+971500000000');
    expect(normalisePhone('+91 00000 00001')).toBe('+910000000001');
  });

  it('falls back to the digits when the number cannot be read as E.164', () => {
    expect(normalisePhone('000 0007')).toBe('0000007');
    expect(normalisePhone('00000 00002')).toBe('0000000002');
    expect(normalisePhone('+0 123 456 789')).toBe('0123456789');
    expect(normalisePhone('123456789012345')).toBe('123456789012345');
  });

  it('gives the same result when applied to its own output', () => {
    for (const input of ['98765 43210', '+44 20 7946 0958', '08262 000000', '000 0007']) {
      const once = normalisePhone(input);
      expect(once).not.toBeNull();
      expect(normalisePhone(once)).toBe(once);
    }
  });

  it('always produces what the database column accepts', () => {
    const inputs = [
      '98765 43210',
      '+44 20 7946 0958',
      '000 0007',
      '(08262) 000000',
      '+0 123 456 789',
      '00 00 00 00 01',
    ];
    for (const input of inputs) {
      // guests_phone_normalised_format: ^\+?[0-9]+$
      expect(normalisePhone(input), input).toMatch(/^\+?[0-9]+$/);
    }
  });

  it('returns null when there is nothing usable', () => {
    const useless: (string | null | undefined)[] = [
      '',
      '   ',
      '12345',
      '123-456',
      'call me',
      '+91',
      '1234567890123456',
      null,
      undefined,
    ];
    for (const value of useless) {
      expect(normalisePhone(value), String(value)).toBeNull();
    }
  });
});

describe('isPlausiblePhone', () => {
  it('accepts numbers with the usual punctuation', () => {
    for (const value of [
      '98765 43210',
      '+91 98765 43210',
      '(+91) 98765-43210',
      '08262-000000',
      '+1 (202) 555.0100',
      '000 0007',
      ' 9876543210 ',
    ]) {
      expect(isPlausiblePhone(value), value).toBe(true);
    }
  });

  it('refuses text, too few or too many digits, and a misplaced plus', () => {
    for (const value of [
      '',
      'phone',
      '98765 43210 (son)',
      '98765 43210 ext 5',
      '123456',
      '1234567890123456',
      '98765+43210',
      '++91 98765 43210',
      '+91 98765 43210+',
      '98765/43210',
    ]) {
      expect(isPlausiblePhone(value), value).toBe(false);
    }
  });
});

describe('normaliseEmail', () => {
  it('trims and lower-cases', () => {
    expect(normaliseEmail('  Test.Guest.One@Example.COM ')).toBe('test.guest.one@example.com');
    expect(normaliseEmail('a@b.in')).toBe('a@b.in');
  });

  it('keeps dots and plus tags: they can be part of a different address', () => {
    expect(normaliseEmail('first.last+stay@example.com')).toBe('first.last+stay@example.com');
  });

  it('returns null when empty', () => {
    expect(normaliseEmail('')).toBeNull();
    expect(normaliseEmail('   ')).toBeNull();
    expect(normaliseEmail(null)).toBeNull();
    expect(normaliseEmail(undefined)).toBeNull();
  });
});

describe('digitsOf', () => {
  it('keeps ASCII digits only', () => {
    expect(digitsOf('+91 (0) 98765-43210')).toBe('9109876543210');
    expect(digitsOf('no digits')).toBe('');
    expect(digitsOf('９８４５４')).toBe('');
  });
});
