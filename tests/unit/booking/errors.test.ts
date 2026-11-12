import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  BookingError,
  ConflictError,
  InvalidTransitionError,
  isBookingError,
  NotFoundError,
  summariseBookingError,
  UnitUnavailableError,
  ValidationError,
} from '@/lib/booking/errors';
import type { AllocationHolder } from '@/lib/booking/types';
import {
  calendarDate,
  issuesToFieldErrors,
  mergeFieldErrors,
  optionalEmail,
  optionalPhone,
  optionalText,
  parseInput,
  patchText,
  recordId,
  requiredText,
  throwIfFieldErrors,
  unitIdList,
  wholeNumber,
  wholeNumberOr,
} from '@/lib/booking/validation';

const UNIT = { id: '11111111-1111-4111-8111-111111111111', code: 'villa-3', name: 'Villa 3' };

function holder(overrides: Partial<AllocationHolder> = {}): AllocationHolder {
  return {
    allocationId: '22222222-2222-4222-8222-222222222222',
    kind: 'reservation',
    unit: UNIT,
    startsOn: '2027-03-02',
    endsOn: '2027-03-05',
    reservation: {
      id: '33333333-3333-4333-8333-333333333333',
      reference: 'SR-4M8T2X',
      status: 'checked_in',
      guestName: 'Test Guest One',
    },
    reason: null,
    externalReference: null,
    ...overrides,
  };
}

describe('booking errors', () => {
  it('are Errors with a stable name and kind', () => {
    const errors: [BookingError, string, string][] = [
      [
        new ValidationError({ checkIn: ['Choose a check-in date.'] }),
        'ValidationError',
        'validation',
      ],
      [new NotFoundError('reservation', 'x'), 'NotFoundError', 'not_found'],
      [
        new UnitUnavailableError({
          reason: 'taken',
          unit: UNIT,
          requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
        }),
        'UnitUnavailableError',
        'unit_unavailable',
      ],
      [
        new InvalidTransitionError({
          entity: 'reservation',
          from: 'checked_out',
          to: 'confirmed',
          allowed: [],
        }),
        'InvalidTransitionError',
        'invalid_transition',
      ],
      [new ConflictError('stay_not_started', 'Too early.'), 'ConflictError', 'conflict'],
    ];
    for (const [error, name, kind] of errors) {
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(BookingError);
      expect(error.name).toBe(name);
      expect(error.kind).toBe(kind);
      expect(isBookingError(error)).toBe(true);
      expect(error.message.length).toBeGreaterThan(5);
      expect(error.stack).toContain(name);
    }
  });

  it('are told apart from other errors', () => {
    expect(isBookingError(new Error('plain'))).toBe(false);
    expect(isBookingError(new TypeError('plain'))).toBe(false);
    expect(isBookingError(null)).toBe(false);
    expect(isBookingError('validation')).toBe(false);
    expect(isBookingError({ kind: 'validation', message: 'not an Error' })).toBe(false);
    // An error made by a second copy of the module is still recognised.
    const foreign = Object.assign(new Error('Villa 3 is not free.'), { kind: 'unit_unavailable' });
    expect(isBookingError(foreign)).toBe(true);
    expect(isBookingError(Object.assign(new Error('x'), { kind: 'something_else' }))).toBe(false);
  });

  it('ValidationError carries messages by field and uses the first as its message', () => {
    const error = new ValidationError(
      { 'guest.phone': ['Enter a phone number.'], checkOut: ['Check-out must be after check-in.'] },
      ['Something about the whole form.'],
    );
    expect(error.message).toBe('Enter a phone number.');
    expect(error.fieldErrors).toEqual({
      'guest.phone': ['Enter a phone number.'],
      checkOut: ['Check-out must be after check-in.'],
    });
    expect(error.formErrors).toEqual(['Something about the whole form.']);
    expect(new ValidationError({}, ['Only a form message.']).message).toBe('Only a form message.');
    expect(new ValidationError({}).message).toContain('not valid');
    expect(ValidationError.forField('reason', 'Say why.').fieldErrors).toEqual({
      reason: ['Say why.'],
    });
  });

  it('NotFoundError names what was looked for', () => {
    const error = new NotFoundError('rate plan', 'abc');
    expect(error.entity).toBe('rate plan');
    expect(error.identifier).toBe('abc');
    expect(error.message).toContain('That rate plan could not be found.');
  });

  it('UnitUnavailableError carries the unit, the nights asked for and what holds them', () => {
    const conflicts = [holder(), holder({ startsOn: '2027-03-06', endsOn: '2027-03-08' })];
    const error = new UnitUnavailableError({
      reason: 'taken',
      unit: UNIT,
      requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
      conflicts,
    });
    expect(error.reason).toBe('taken');
    expect(error.unit).toEqual(UNIT);
    expect(error.requested).toEqual({ startsOn: '2027-03-01', endsOn: '2027-03-04' });
    expect(error.conflicts).toEqual(conflicts);
    expect(error.conflict).toEqual(conflicts[0]);
    expect(error.conflictingDates).toEqual({ startsOn: '2027-03-02', endsOn: '2027-03-05' });
    expect(error.message).toBe(
      'Villa 3 is not free for 1 Mar 2027 to 4 Mar 2027. Reservation SR-4M8T2X (checked in) holds it from 2 Mar 2027 to 5 Mar 2027. Choose another villa or change the dates.',
    );
    // The message never names the other guest.
    expect(error.message).not.toContain('Test Guest One');
  });

  it('UnitUnavailableError describes blocks, external holds and out-of-service units', () => {
    const requested = { startsOn: '2027-03-01', endsOn: '2027-03-04' };
    const blocked = new UnitUnavailableError({
      reason: 'taken',
      unit: UNIT,
      requested,
      conflicts: [holder({ kind: 'block', reservation: null, reason: 'Roof repairs' })],
    });
    expect(blocked.message).toContain(
      'It is blocked from 2 Mar 2027 to 5 Mar 2027 (Roof repairs).',
    );

    const external = new UnitUnavailableError({
      reason: 'taken',
      unit: UNIT,
      requested,
      conflicts: [holder({ kind: 'external_hold', reservation: null, externalReference: 'abc' })],
    });
    expect(external.message).toContain('Another calendar holds it from 2 Mar 2027 to 5 Mar 2027.');

    const outOfService = new UnitUnavailableError({
      reason: 'out_of_service',
      unit: UNIT,
      requested,
    });
    expect(outOfService.message).toBe(
      'Villa 3 is out of service and cannot take new stays or blocks. Put it back in service, or choose another villa.',
    );
    expect(outOfService.conflict).toBeNull();
    expect(outOfService.conflictingDates).toBeNull();

    const unknown = new UnitUnavailableError({ reason: 'taken', unit: null, requested });
    expect(unknown.message).toBe(
      'One of the villas chosen is not free for 1 Mar 2027 to 4 Mar 2027. Choose another villa or change the dates.',
    );
  });

  it('InvalidTransitionError says what is allowed instead', () => {
    const error = new InvalidTransitionError({
      entity: 'reservation',
      from: 'confirmed',
      to: 'checked_out',
      allowed: ['checked_in', 'cancelled', 'no_show'],
    });
    expect(error).toMatchObject({
      entity: 'reservation',
      from: 'confirmed',
      to: 'checked_out',
      allowed: ['checked_in', 'cancelled', 'no_show'],
    });
    expect(error.message).toBe(
      'This reservation is "confirmed" and cannot be changed to "checked out". From "confirmed" it can become: checked in, cancelled, no show.',
    );
    const final = new InvalidTransitionError({
      entity: 'enquiry',
      from: 'converted',
      to: 'closed',
      allowed: [],
    });
    expect(final.message).toContain('Nothing can follow "converted".');
    const custom = new InvalidTransitionError({
      entity: 'reservation',
      from: 'no_show',
      to: 'tentative',
      allowed: [],
      message: 'Only a cancelled reservation can be reopened.',
    });
    expect(custom.message).toBe('Only a cancelled reservation can be reopened.');
  });

  it('ConflictError carries a code and details', () => {
    const error = new ConflictError('unit_has_future_allocations', 'Villa 2 still holds 1 stay.', {
      heldAllocations: [holder()],
    });
    expect(error.code).toBe('unit_has_future_allocations');
    expect(error.details.heldAllocations).toHaveLength(1);
    expect(new ConflictError('stay_not_started', 'Too early.').details).toEqual({});
  });

  it('summarises to plain data that can cross to the browser', () => {
    const validation = summariseBookingError(
      new ValidationError({ adults: ['At least one adult is needed.'] }, ['Form message.']),
    );
    expect(validation).toEqual({
      kind: 'validation',
      message: 'At least one adult is needed.',
      fieldErrors: { adults: ['At least one adult is needed.'] },
      formErrors: ['Form message.'],
      code: null,
    });
    const conflict = summariseBookingError(new ConflictError('stay_not_started', 'Too early.'));
    expect(conflict).toEqual({
      kind: 'conflict',
      message: 'Too early.',
      fieldErrors: {},
      formErrors: ['Too early.'],
      code: 'stay_not_started',
    });
    const unavailable = summariseBookingError(
      new UnitUnavailableError({
        reason: 'out_of_service',
        unit: UNIT,
        requested: { startsOn: '2027-03-01', endsOn: '2027-03-04' },
      }),
    );
    expect(unavailable.kind).toBe('unit_unavailable');
    expect(unavailable.formErrors).toEqual([unavailable.message]);
    expect(JSON.parse(JSON.stringify(unavailable))).toEqual(unavailable);
  });
});

describe('validation building blocks', () => {
  it('parseInput returns the parsed value or throws a ValidationError with every message', () => {
    const schema = z.object({
      name: requiredText({ label: 'a name', max: 10 }),
      nights: wholeNumber({ label: 'the number of nights', min: 1, max: 30 }),
      guest: z.object({ phone: optionalPhone(), email: optionalEmail() }),
    });
    expect(
      parseInput(schema, { name: '  Asha ', nights: 2, guest: { phone: ' 98765 43210 ' } }),
    ).toEqual({ name: 'Asha', nights: 2, guest: { phone: '98765 43210' } });

    let thrown: unknown;
    try {
      parseInput(schema, { name: '', nights: 0, guest: { phone: 'x', email: 'y' } });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ValidationError);
    expect((thrown as ValidationError).fieldErrors).toEqual({
      name: ['Enter a name.'],
      nights: ['The number of nights must be at least 1.'],
      'guest.phone': [
        'Enter a phone number with its STD or country code, for example +91 98765 43210.',
      ],
      'guest.email': ['Enter an email address like name@example.com.'],
    });
  });

  it('issuesToFieldErrors uses dotted paths, keeps form-level messages apart and drops repeats', () => {
    const schema = z
      .object({ unitIds: z.array(z.uuid({ error: 'Choose a villa.' })) })
      .refine(() => false, 'Whole form is wrong.');
    const result = schema.safeParse({ unitIds: ['a', 'b'] });
    expect(result.success).toBe(false);
    const { fieldErrors } = issuesToFieldErrors(result.error?.issues ?? []);
    expect(fieldErrors).toEqual({
      'unitIds.0': ['Choose a villa.'],
      'unitIds.1': ['Choose a villa.'],
    });

    const whole = schema.safeParse({ unitIds: [] });
    expect(issuesToFieldErrors(whole.error?.issues ?? [])).toEqual({
      fieldErrors: {},
      formErrors: ['Whole form is wrong.'],
    });
    expect(
      issuesToFieldErrors([
        { code: 'custom', path: ['a'], message: 'Same.', input: undefined },
        { code: 'custom', path: ['a'], message: 'Same.', input: undefined },
      ]).fieldErrors,
    ).toEqual({ a: ['Same.'] });
  });

  it('mergeFieldErrors and throwIfFieldErrors', () => {
    const merged = mergeFieldErrors({ a: ['One.'] }, { a: ['One.', 'Two.'], b: ['Three.'] });
    expect(merged).toEqual({ a: ['One.', 'Two.'], b: ['Three.'] });
    expect(() => throwIfFieldErrors({})).not.toThrow();
    expect(() => throwIfFieldErrors(merged)).toThrow(ValidationError);
  });

  it('requiredText gives one message at a time', () => {
    const name = requiredText({ label: 'a name', min: 2, max: 5 });
    const messages = (value: unknown) =>
      name.safeParse(value).error?.issues.map((issue) => issue.message) ?? [];
    expect(name.parse('  Asha ')).toBe('Asha');
    expect(messages('')).toEqual(['Enter a name.']);
    expect(messages('   ')).toEqual(['Enter a name.']);
    expect(messages(undefined)).toEqual(['Enter a name.']);
    expect(messages(null)).toEqual(['Enter a name.']);
    expect(messages(7)).toEqual(['Enter a name.']);
    expect(messages('A')).toEqual(['Enter a name (at least 2 characters).']);
    expect(messages('Ashwini')).toEqual(['Keep a name to 5 characters or fewer.']);
  });

  it('optionalText turns blank into null; patchText also keeps "not given" apart', () => {
    const created = z.object({ notes: optionalText({ label: 'the notes', max: 5 }) });
    expect(created.parse({})).toEqual({ notes: null });
    expect(created.parse({ notes: null })).toEqual({ notes: null });
    expect(created.parse({ notes: '   ' })).toEqual({ notes: null });
    expect(created.parse({ notes: ' hi ' })).toEqual({ notes: 'hi' });
    expect(created.safeParse({ notes: 'too long' }).success).toBe(false);

    const patched = z.object({ notes: patchText({ label: 'the notes', max: 5 }) });
    expect(patched.parse({}).notes).toBeUndefined();
    expect(patched.parse({ notes: '' })).toEqual({ notes: null });
    expect(patched.parse({ notes: null })).toEqual({ notes: null });
    expect(patched.parse({ notes: 'ok' })).toEqual({ notes: 'ok' });
  });

  it('wholeNumber refuses fractions, text and out-of-range values', () => {
    const adults = wholeNumber({
      label: 'the number of adults',
      min: 1,
      max: 10,
      tooSmall: 'At least one adult is needed.',
    });
    const message = (value: unknown) => adults.safeParse(value).error?.issues[0]?.message;
    expect(adults.parse(3)).toBe(3);
    expect(message(0)).toBe('At least one adult is needed.');
    expect(message(11)).toBe('The number of adults must be 10 or fewer.');
    for (const value of [1.5, '2', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(message(value), String(value)).toBe('Enter the number of adults as a whole number.');
    }
    const children = z.object({
      children: wholeNumberOr(0, { label: 'children', min: 0, max: 9 }),
    });
    expect(children.parse({})).toEqual({ children: 0 });
    expect(children.parse({ children: null })).toEqual({ children: 0 });
    expect(children.parse({ children: 4 })).toEqual({ children: 4 });
    expect(children.safeParse({ children: -1 }).success).toBe(false);
  });

  it('calendarDate accepts real days only, with one message', () => {
    const date = calendarDate('a check-in date');
    const messages = (value: unknown) =>
      date.safeParse(value).error?.issues.map((issue) => issue.message) ?? [];
    expect(date.parse(' 2027-02-14 ')).toBe('2027-02-14');
    expect(date.parse('2028-02-29')).toBe('2028-02-29');
    expect(messages('')).toEqual(['Choose a check-in date.']);
    expect(messages(undefined)).toEqual(['Choose a check-in date.']);
    expect(messages('2027-02-29')).toEqual([
      'Enter a check-in date as a real date, for example 2027-02-14.',
    ]);
    expect(messages('14/02/2027')).toHaveLength(1);
    expect(messages(new Date())).toEqual(['Choose a check-in date.']);
  });

  it('recordId and unitIdList', () => {
    expect(recordId('a guest').parse('11111111-1111-4111-8111-11111111AAAA')).toBe(
      '11111111-1111-4111-8111-11111111aaaa',
    );
    expect(recordId('a guest').safeParse('nope').error?.issues[0]?.message).toBe('Choose a guest.');

    const list = unitIdList();
    const first = '11111111-1111-4111-8111-111111111111';
    const second = '22222222-2222-4222-8222-222222222222';
    expect(list.parse([first, second])).toEqual([first, second]);
    const message = (value: unknown) => list.safeParse(value).error?.issues[0]?.message;
    expect(message([])).toBe('Choose at least one villa.');
    expect(message(undefined)).toBe('Choose at least one villa.');
    expect(message('not a list')).toBe('Choose at least one villa.');
    expect(message([first, first.toUpperCase()])).toBe('The same villa was chosen twice.');
    expect(message(Array(21).fill(first))).toBe('Choose 20 villas or fewer.');
  });

  it('optionalEmail and optionalPhone treat blank as not given', () => {
    const email = optionalEmail();
    expect(email.parse('')).toBeUndefined();
    expect(email.parse(null)).toBeUndefined();
    expect(email.parse(undefined)).toBeUndefined();
    expect(email.parse(' Guest@Example.com ')).toBe('Guest@Example.com');
    expect(email.safeParse('guest@example').success).toBe(false);
    expect(email.safeParse(`${'a'.repeat(250)}@example.com`).success).toBe(false);

    const phone = optionalPhone();
    expect(phone.parse('  ')).toBeUndefined();
    expect(phone.parse(' +91 98765 43210 ')).toBe('+91 98765 43210');
    expect(phone.safeParse('12345').success).toBe(false);
  });
});
