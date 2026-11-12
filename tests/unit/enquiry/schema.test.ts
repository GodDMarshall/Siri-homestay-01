import { describe, expect, it } from 'vitest';
import { getEstateFact } from '@/content/facts';
import { roomSlugs } from '@/content/rooms';
import { checkEnquiryStay } from '@/lib/booking/rules';
import {
  CHECK_IN_PAST_MESSAGE,
  CHECK_OUT_ORDER_MESSAGE,
  ENQUIRY_FIELDS,
  FIELD_IDS,
  FIELD_LABELS,
  FORM_LIMITS,
  FORM_TOKEN_FIELD,
  HONEYPOT_FIELD,
  MESSAGE_MAX_LENGTH,
  VILLA_COUNT,
} from '@/lib/enquiry/constants';
import {
  CONSENT_MESSAGE,
  PHONE_FORMAT_MESSAGE,
  parseEnquiryForm,
  readEnquiryForm,
  type EnquiryInput,
} from '@/lib/enquiry/schema';
import { EMPTY_ENQUIRY_VALUES, type EnquiryFormValues } from '@/lib/enquiry/values';

/** A form a careful visitor would send. Fictional details only. */
const GOOD: EnquiryFormValues = {
  fullName: 'Test Guest Schema',
  phone: '+91 00000 31415',
  email: 'test.guest.schema@example.com',
  checkIn: '2027-02-14',
  checkOut: '2027-02-16',
  adults: '2',
  children: '1',
  villas: '1',
  message: 'Is breakfast included?',
  room: 'timber-room',
  consent: true,
};

function parsed(overrides: Partial<EnquiryFormValues> = {}): EnquiryInput {
  const result = parseEnquiryForm({ ...GOOD, ...overrides });
  if (!result.success) {
    throw new Error(`Expected the form to pass: ${JSON.stringify(result.fieldErrors)}`);
  }
  return result.data;
}

function errors(overrides: Partial<EnquiryFormValues>, today?: string) {
  const result = parseEnquiryForm({ ...GOOD, ...overrides }, { today });
  return result.success ? {} : result.fieldErrors;
}

describe('a well-formed enquiry', () => {
  it('comes out typed, with numbers as numbers', () => {
    expect(parsed()).toEqual({
      fullName: 'Test Guest Schema',
      phone: '+91 00000 31415',
      email: 'test.guest.schema@example.com',
      checkIn: '2027-02-14',
      checkOut: '2027-02-16',
      adults: 2,
      children: 1,
      villas: 1,
      message: 'Is breakfast included?',
      room: 'timber-room',
      consent: true,
    });
  });

  it('trims every answer and tidies spaces inside the name', () => {
    const data = parsed({
      fullName: '  Test   Guest\tSchema ',
      phone: '  98765 43210 ',
      email: '  test.guest.schema@example.com  ',
      checkIn: ' 2027-02-14 ',
      checkOut: '2027-02-16 ',
      adults: ' 4 ',
      villas: ' 2',
      message: '  Two cars.  ',
    });
    expect(data.fullName).toBe('Test Guest Schema');
    expect(data.phone).toBe('98765 43210');
    expect(data.email).toBe('test.guest.schema@example.com');
    expect(data.checkIn).toBe('2027-02-14');
    expect(data.checkOut).toBe('2027-02-16');
    expect(data.adults).toBe(4);
    expect(data.villas).toBe(2);
    expect(data.message).toBe('Two cars.');
  });

  it('treats an empty email and an empty message as not given', () => {
    const data = parsed({ email: '   ', message: ' \n ' });
    expect(data.email).toBeNull();
    expect(data.message).toBeNull();
  });

  it('reads an empty children field as none', () => {
    expect(parsed({ children: '' }).children).toBe(0);
  });
});

describe('name', () => {
  it('is required', () => {
    expect(errors({ fullName: '   ' }).fullName).toBe('Enter your name.');
  });

  it('needs at least two characters and at most 120', () => {
    expect(errors({ fullName: 'A' }).fullName).toMatch(/at least 2/);
    expect(parsed({ fullName: 'Jo' }).fullName).toBe('Jo');
    expect(parsed({ fullName: 'x'.repeat(120) }).fullName).toHaveLength(120);
    expect(errors({ fullName: 'x'.repeat(121) }).fullName).toMatch(/120 characters or fewer/);
  });

  it('accepts names in Indian scripts', () => {
    expect(parsed({ fullName: 'ಪರೀಕ್ಷಾ ಅತಿಥಿ' }).fullName).toBe('ಪರೀಕ್ಷಾ ಅತಿಥಿ');
  });
});

describe('phone', () => {
  it('is required, unlike in the booking core, because the homestay replies by phone', () => {
    expect(errors({ phone: '' }).phone).toBe('Enter a phone number we can reach you on.');
  });

  it.each([
    '98765 43210',
    '098765 43210',
    '+91 98765 43210',
    '+91-98765-43210',
    '(08262) 000000',
    '0091 98765 43210',
    '+44 20 7946 0000',
    '8262.000.000',
  ])('accepts %s', (phone) => {
    expect(parsed({ phone }).phone).toBe(phone);
  });

  it.each([
    ['too short', '12345'],
    ['too many digits', '1234567890123456'],
    ['letters', 'call me maybe'],
    ['a plus sign in the middle', '98765+43210'],
    ['two plus signs', '++91 98765 43210'],
    ['an extension in words', '98765 43210 ext 5'],
    ['longer than the field allows', `+91 ${'9 '.repeat(15)}`],
  ])('refuses %s', (_why, phone) => {
    expect(errors({ phone }).phone).toBe(PHONE_FORMAT_MESSAGE);
  });
});

describe('email', () => {
  it.each([
    'plainaddress',
    'two@@example.com',
    'name@',
    '@example.com',
    'name@example',
    'a b@example.com',
  ])('refuses %s', (email) => {
    expect(errors({ email }).email).toMatch(/name@example\.com/);
  });

  it('refuses an address longer than 254 characters', () => {
    const email = `${'a'.repeat(250)}@example.com`;
    expect(errors({ email }).email).toBeDefined();
  });
});

describe('dates', () => {
  it('asks for both dates', () => {
    expect(errors({ checkIn: '', checkOut: '' })).toEqual({
      checkIn: 'Choose your check-in date.',
      checkOut: 'Choose your check-out date.',
    });
  });

  it.each(['2027-02-30', '2027-13-01', '14/02/2027', '2027-2-14', 'tomorrow', '2027-02-14T00:00'])(
    'refuses %s as a date',
    (value) => {
      expect(errors({ checkIn: value }).checkIn).toMatch(/real date/);
      expect(errors({ checkOut: value }).checkOut).toMatch(/real date/);
    },
  );

  it('accepts 29 February in a leap year only', () => {
    expect(parsed({ checkIn: '2028-02-29', checkOut: '2028-03-01' }).checkIn).toBe('2028-02-29');
    expect(errors({ checkIn: '2027-02-29' }).checkIn).toMatch(/real date/);
  });

  it('needs check-out after check-in', () => {
    expect(errors({ checkIn: '2027-02-14', checkOut: '2027-02-14' }).checkOut).toBe(
      CHECK_OUT_ORDER_MESSAGE,
    );
    expect(errors({ checkIn: '2027-02-14', checkOut: '2027-02-13' }).checkOut).toBe(
      CHECK_OUT_ORDER_MESSAGE,
    );
    expect(parsed({ checkIn: '2027-02-14', checkOut: '2027-02-15' }).checkOut).toBe('2027-02-15');
  });

  it('compares the dates across a month and a year without a clock', () => {
    expect(parsed({ checkIn: '2026-12-31', checkOut: '2027-01-01' }).checkOut).toBe('2027-01-01');
  });

  it('reports a check-in before today only when told what today is', () => {
    expect(errors({ checkIn: '2027-02-14', checkOut: '2027-02-16' }, '2027-02-15').checkIn).toBe(
      CHECK_IN_PAST_MESSAGE,
    );
    expect(errors({}, '2027-02-14')).toEqual({});
    expect(errors({})).toEqual({});
  });

  it('uses the booking core’s own sentences, so the first and the final check read the same', () => {
    const core = checkEnquiryStay(
      { checkIn: '2027-02-10', checkOut: '2027-02-10', adults: 2, children: 0, unitsRequested: 1 },
      FORM_LIMITS,
      { today: '2027-02-14', requestableUnits: VILLA_COUNT },
    );
    expect(core.checkIn).toEqual([CHECK_IN_PAST_MESSAGE]);
    expect(core.checkOut).toEqual([CHECK_OUT_ORDER_MESSAGE]);
  });
});

describe('guests and villas', () => {
  it.each(['2.5', '-1', '1e2', 'two', '٢', '1 2', '0x10', '+3'])(
    'refuses "%s" as a number of adults',
    (adults) => {
      expect(errors({ adults }).adults).toBe('Enter the number of adults as a whole number.');
    },
  );

  it('needs at least one adult', () => {
    expect(errors({ adults: '0' }).adults).toBe('At least one adult is needed.');
    expect(errors({ adults: '' }).adults).toBe('Enter the number of adults.');
  });

  it('accepts leading zeros as the number they mean', () => {
    expect(parsed({ adults: '02', children: '00' })).toMatchObject({ adults: 2, children: 0 });
  });

  it('stops only an absurd group size: the property’s own limit is applied when saving', () => {
    expect(parsed({ adults: '41' }).adults).toBe(41);
    expect(parsed({ adults: '500' }).adults).toBe(500);
    expect(errors({ adults: '501' }).adults).toMatch(/phone us/);
    expect(errors({ children: '501' }).children).toMatch(/phone us/);
    expect(errors({ children: '1.5' }).children).toMatch(/whole number/);
  });

  it(`takes one to ${VILLA_COUNT} villas`, () => {
    for (let villas = 1; villas <= VILLA_COUNT; villas += 1) {
      expect(parsed({ villas: String(villas) }).villas).toBe(villas);
    }
    expect(errors({ villas: '0' }).villas).toBe('Choose between 1 and 5 villas.');
    expect(errors({ villas: '6' }).villas).toBe(
      'There are 5 villas. Choose between 1 and 5 villas.',
    );
    expect(errors({ villas: '' }).villas).toBe('Choose between 1 and 5 villas.');
    expect(errors({ villas: 'all' }).villas).toBe('Choose between 1 and 5 villas.');
  });

  it('counts the villas the way the content does', () => {
    expect(getEstateFact('villas')?.value).toBe('Five');
    expect(VILLA_COUNT).toBe(5);
  });
});

describe('message', () => {
  it(`takes up to ${MESSAGE_MAX_LENGTH} characters`, () => {
    expect(parsed({ message: 'm'.repeat(MESSAGE_MAX_LENGTH) }).message).toHaveLength(
      MESSAGE_MAX_LENGTH,
    );
    expect(errors({ message: 'm'.repeat(MESSAGE_MAX_LENGTH + 1) }).message).toBe(
      'Keep your message to 2000 characters or fewer. It is 2001 now.',
    );
  });

  it('counts a line break once, as the text box does, although it is posted as two characters', () => {
    const lines = Array.from({ length: 400 }, () => 'four').join('\r\n');
    // 400 words of four letters and 399 breaks: 1999 characters in the box, 2398 on the wire.
    expect(lines.length).toBe(2398);
    const data = parsed({ message: lines });
    expect(data.message).toHaveLength(1999);
    expect(data.message).not.toContain('\r');
  });
});

describe('room', () => {
  it.each(roomSlugs)('keeps the room journey %s', (slug) => {
    expect(parsed({ room: slug }).room).toBe(slug);
  });

  it.each(['', 'villa-3', 'Timber-Room', 'timber-room; drop table', '../admin', 'x'.repeat(300)])(
    'drops "%s": the note is a hint and the visitor cannot correct a hidden field',
    (room) => {
      expect(parsed({ room }).room).toBeNull();
    },
  );
});

describe('consent', () => {
  it('is required', () => {
    expect(errors({ consent: false }).consent).toBe(CONSENT_MESSAGE);
  });
});

describe('everything at once', () => {
  it('reports every field that needs attention in one go', () => {
    const result = parseEnquiryForm(
      {
        ...EMPTY_ENQUIRY_VALUES,
        email: 'nope',
        checkIn: '2027-02-10',
        checkOut: '2027-02-09',
        adults: 'x',
        villas: '9',
        message: 'm'.repeat(2001),
      },
      { today: '2027-02-14' },
    );
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(Object.keys(result.fieldErrors).sort()).toEqual(
      [
        'adults',
        'checkIn',
        'checkOut',
        'consent',
        'email',
        'fullName',
        'message',
        'phone',
        'villas',
      ].sort(),
    );
  });

  it('gives one message per field', () => {
    const result = parseEnquiryForm({ ...EMPTY_ENQUIRY_VALUES, fullName: '' });
    if (result.success) throw new Error('expected errors');
    for (const message of Object.values(result.fieldErrors)) {
      expect(typeof message).toBe('string');
      expect(message).not.toMatch(/!/);
    }
  });
});

describe('reading the posted form', () => {
  function post(entries: Record<string, string | Blob>): FormData {
    const formData = new FormData();
    for (const [name, value] of Object.entries(entries)) formData.append(name, value);
    return formData;
  }

  it('reads fields by name and ignores what React and strangers add', () => {
    const raw = readEnquiryForm(
      post({
        $ACTION_REF_1: '',
        '$ACTION_1:0': '{"id":"x"}',
        fullName: 'Test Guest Schema',
        phone: '98765 43210',
        email: '',
        checkIn: '2027-02-14',
        checkOut: '2027-02-16',
        adults: '2',
        children: '0',
        villas: '1',
        message: '',
        room: 'garden-room',
        consent: 'yes',
        [HONEYPOT_FIELD]: '',
        [FORM_TOKEN_FIELD]: 'v1.token',
        status: 'converted',
        internalNotes: 'injected',
      }),
    );
    expect(raw).toEqual({
      values: {
        fullName: 'Test Guest Schema',
        phone: '98765 43210',
        email: '',
        checkIn: '2027-02-14',
        checkOut: '2027-02-16',
        adults: '2',
        children: '0',
        villas: '1',
        message: '',
        room: 'garden-room',
        consent: true,
      },
      honeypot: '',
      formToken: 'v1.token',
    });
  });

  it('reads a missing field as empty and an unticked box as no consent', () => {
    const raw = readEnquiryForm(post({ fullName: 'Test Guest Schema' }));
    expect(raw.values.consent).toBe(false);
    expect(raw.values.phone).toBe('');
    expect(raw.honeypot).toBe('');
    expect(raw.formToken).toBe('');
  });

  it('reads a file where text belongs as empty', () => {
    const raw = readEnquiryForm(post({ fullName: new Blob(['x']), message: new Blob(['y']) }));
    expect(raw.values.fullName).toBe('');
    expect(raw.values.message).toBe('');
  });

  it('passes the honeypot through for the robot check', () => {
    expect(readEnquiryForm(post({ [HONEYPOT_FIELD]: 'https://example.com' })).honeypot).toBe(
      'https://example.com',
    );
  });
});

describe('the form’s vocabulary', () => {
  it('has a label and a distinct id for every field', () => {
    for (const field of ENQUIRY_FIELDS) {
      expect(FIELD_LABELS[field]).toBeTruthy();
      expect(FIELD_IDS[field]).toMatch(/^enquiry-[a-z-]+$/);
    }
    expect(new Set(Object.values(FIELD_IDS)).size).toBe(ENQUIRY_FIELDS.length);
  });

  it('offers the bounds of a newly seeded property', () => {
    expect(FORM_LIMITS).toEqual({
      minNights: 1,
      maxNights: 30,
      bookingWindowDays: 365,
      maxGuestsPerEnquiry: 40,
    });
  });
});
