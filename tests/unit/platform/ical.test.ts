import { describe, expect, it } from 'vitest';
import {
  parseCalendar,
  serializeCalendar,
  type IcalCalendar,
  type IcalEvent,
} from '@/lib/channels/ical';

const DTSTAMP = new Date('2027-01-15T08:30:45.000Z');
const PRODID = '-//Siri Homestay//Availability//EN';

function event(overrides: Partial<IcalEvent> = {}): IcalEvent {
  return {
    uid: 'a1b2c3@sirihomestay.in',
    startsOn: '2027-03-01',
    endsOn: '2027-03-04',
    summary: 'Not available',
    description: null,
    status: 'CONFIRMED',
    ...overrides,
  };
}

function calendar(events: IcalEvent[], name: string | null = 'Villa 1'): IcalCalendar {
  return { prodId: PRODID, name, events };
}

const octets = (line: string) => new TextEncoder().encode(line).length;

describe('serializeCalendar', () => {
  it('writes an all-day event with an exclusive end date', () => {
    const text = serializeCalendar(calendar([event()]), { dtstamp: DTSTAMP });
    expect(text).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Siri Homestay//Availability//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:Villa 1',
        'BEGIN:VEVENT',
        'UID:a1b2c3@sirihomestay.in',
        'DTSTAMP:20270115T083045Z',
        // A stay of 1 to 4 March holds the nights of 1, 2 and 3 March: DTEND is the 4th.
        'DTSTART;VALUE=DATE:20270301',
        'DTEND;VALUE=DATE:20270304',
        'SUMMARY:Not available',
        'STATUS:CONFIRMED',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('is deterministic: the same input gives the same text', () => {
    const input = calendar([
      event(),
      event({ uid: 'second@sirihomestay.in', startsOn: '2027-04-10', endsOn: '2027-04-11' }),
    ]);
    expect(serializeCalendar(input, { dtstamp: DTSTAMP })).toBe(
      serializeCalendar(input, { dtstamp: DTSTAMP }),
    );
  });

  it('ends every line with CRLF and never uses a bare line feed', () => {
    const text = serializeCalendar(
      calendar([event({ description: 'line one\nline two\r\nline three' })]),
      { dtstamp: DTSTAMP },
    );
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('escapes backslashes, semicolons, commas and line breaks in text', () => {
    const text = serializeCalendar(
      calendar(
        [event({ summary: 'Blocked; owner, family', description: 'C:\\path\nsecond line' })],
        'Villas, all; of them',
      ),
      { dtstamp: DTSTAMP },
    );
    expect(text).toContain('SUMMARY:Blocked\\; owner\\, family\r\n');
    expect(text).toContain('DESCRIPTION:C:\\\\path\\nsecond line\r\n');
    expect(text).toContain('X-WR-CALNAME:Villas\\, all\\; of them\r\n');
  });

  it('folds lines at 75 octets with a leading space on continuation lines', () => {
    const long = 'Closed for maintenance of the roof tiles and the garden path. '.repeat(4).trim();
    const text = serializeCalendar(calendar([event({ description: long })]), { dtstamp: DTSTAMP });
    const lines = text.split('\r\n');
    for (const line of lines) expect(octets(line)).toBeLessThanOrEqual(75);

    const start = lines.findIndex((line) => line.startsWith('DESCRIPTION:'));
    const continuation = lines.slice(start + 1, lines.indexOf('STATUS:CONFIRMED'));
    expect(continuation.length).toBeGreaterThan(1);
    for (const line of continuation) expect(line.startsWith(' ')).toBe(true);
    // The first physical line is filled to exactly 75 octets before folding.
    expect(octets(lines[start] ?? '')).toBe(75);
    // Unfolding gives back the logical line.
    expect([lines[start], ...continuation.map((line) => line.slice(1))].join('')).toBe(
      `DESCRIPTION:${long}`,
    );
  });

  it('counts octets, not characters, and never splits a multi-byte character', () => {
    // Each Kannada letter is three octets in UTF-8; the emoji is four.
    const summary = `${'ಸಿರಿ ಹೋಂಸ್ಟೇ '.repeat(8)}🌿 café`;
    const text = serializeCalendar(calendar([event({ summary })]), { dtstamp: DTSTAMP });
    for (const line of text.split('\r\n')) {
      expect(octets(line)).toBeLessThanOrEqual(75);
      // A split character would leave a replacement character after a decode round trip.
      expect(new TextDecoder('utf-8', { fatal: true }).decode(new TextEncoder().encode(line))).toBe(
        line,
      );
      expect(line).not.toContain('\uFFFD');
    }
    expect(parseCalendar(text).events[0]?.summary).toBe(summary);
  });

  it('refuses events it cannot write correctly', () => {
    const write = (bad: Partial<IcalEvent>) => () =>
      serializeCalendar(calendar([event(bad)]), { dtstamp: DTSTAMP });
    expect(write({ uid: '' })).toThrow(/UID/);
    expect(write({ uid: 'two\nlines' })).toThrow(/UID/);
    expect(write({ endsOn: '2027-03-01' })).toThrow(/end after/);
    expect(write({ endsOn: '2027-02-28' })).toThrow(/end after/);
    expect(write({ startsOn: '2027-02-30' })).toThrow(/calendar dates/);
    expect(write({ startsOn: '01/03/2027' })).toThrow(/calendar dates/);
    expect(() => serializeCalendar(calendar([event()]), { dtstamp: new Date('nonsense') })).toThrow(
      /dtstamp/,
    );
  });
});

describe('parseCalendar', () => {
  it('round-trips what the serialiser writes, including folding and escaping', () => {
    const events: IcalEvent[] = [
      event(),
      event({
        uid: 'reservation;with,odd\\uid@sirihomestay.in',
        startsOn: '2027-12-30',
        endsOn: '2028-01-02',
        summary: 'Semi; comma, backslash \\ and a "quote": done',
        description: `First line\nSecond line with a very long tail ${'x'.repeat(200)}\n\nAfter an empty line`,
        status: 'TENTATIVE',
      }),
      event({
        uid: 'plain@sirihomestay.in',
        startsOn: '2028-02-28',
        endsOn: '2028-03-01',
        summary: null,
        status: null,
      }),
      event({
        uid: 'kannada@sirihomestay.in',
        summary: `ಸಿರಿ ಹೋಂಸ್ಟೇ ${'ಕಾಫಿ '.repeat(30)}`.trim(),
        status: 'CANCELLED',
      }),
    ];
    const text = serializeCalendar(calendar(events, 'Villa 3; garden side'), { dtstamp: DTSTAMP });
    const parsed = parseCalendar(text);

    expect(parsed.problems).toEqual([]);
    expect(parsed.prodId).toBe(PRODID);
    expect(parsed.name).toBe('Villa 3; garden side');
    expect(parsed.events).toEqual(events);
    // And again: text -> events -> text is stable.
    expect(
      serializeCalendar(
        { prodId: PRODID, name: parsed.name, events: parsed.events },
        { dtstamp: DTSTAMP },
      ),
    ).toBe(text);
  });

  it('keeps the exclusive end date as it is', () => {
    const parsed = parseCalendar(
      serializeCalendar(calendar([event({ startsOn: '2027-03-01', endsOn: '2027-03-02' })]), {
        dtstamp: DTSTAMP,
      }),
    );
    expect(parsed.events[0]).toMatchObject({ startsOn: '2027-03-01', endsOn: '2027-03-02' });
  });

  it('reads a calendar written by someone else: LF line ends, tabs, lower case, unknown parts', () => {
    const text = [
      '\uFEFFBEGIN:VCALENDAR',
      'PRODID;X-PARAM="a:b;c":-//Some Channel//Hosting Calendar 1.0//EN',
      'VERSION:2.0',
      'X-UNKNOWN-THING:whatever, with: colons',
      'BEGIN:VTIMEZONE',
      'TZID:Asia/Kolkata',
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'dtend;value=date:20270412',
      'DTSTART;VALUE=DATE:20270410',
      'UID:1418fb94e984-abc@channel.example',
      'DESCRIPTION:Reservation URL: https://channel.example/r/XYZ\\nPhone',
      '\t Number (Last 4 Digits): 1234',
      'SUMMARY:Reserved',
      'X-SOMETHING;VALUE=TEXT:ignored',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:This alarm text must not replace the event text',
      'TRIGGER:-PT15M',
      'END:VALARM',
      'END:VEVENT',
      'this line is not a property at all',
      'BEGIN:VEVENT',
      'UID:second@channel.example',
      'DTSTART;VALUE=DATE:20270501',
      'DTEND;VALUE=DATE:20270503',
      'SUMMARY:Channel (Not available)',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\n');

    const parsed = parseCalendar(text);
    expect(parsed.problems).toEqual([]);
    expect(parsed.prodId).toBe('-//Some Channel//Hosting Calendar 1.0//EN');
    expect(parsed.events).toEqual([
      {
        uid: '1418fb94e984-abc@channel.example',
        startsOn: '2027-04-10',
        endsOn: '2027-04-12',
        summary: 'Reserved',
        description:
          'Reservation URL: https://channel.example/r/XYZ\nPhone Number (Last 4 Digits): 1234',
        status: null,
      },
      {
        uid: 'second@channel.example',
        startsOn: '2027-05-01',
        endsOn: '2027-05-03',
        summary: 'Channel (Not available)',
        description: null,
        status: null,
      },
    ]);
  });

  it('reduces date-times to days and gives an event without an end one day', () => {
    const wrap = (lines: string[]) =>
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        ...lines,
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
    const only = (lines: string[]) => parseCalendar(wrap(lines)).events[0];

    // Arrive on the 1st in the afternoon, leave on the 3rd in the morning: nights of the 1st and 2nd.
    expect(only(['UID:a', 'DTSTART:20270301T140000', 'DTEND:20270303T110000'])).toMatchObject({
      startsOn: '2027-03-01',
      endsOn: '2027-03-03',
    });
    expect(
      only([
        'UID:b',
        'DTSTART;TZID=Asia/Kolkata:20270301T140000',
        'DTEND;TZID=Asia/Kolkata:20270301T180000',
      ]),
    ).toMatchObject({ startsOn: '2027-03-01', endsOn: '2027-03-02' });
    expect(only(['UID:c', 'DTSTART;VALUE=DATE:20270301'])).toMatchObject({
      startsOn: '2027-03-01',
      endsOn: '2027-03-02',
    });
    expect(only(['UID:d', 'DTSTART;VALUE=DATE:20270301', 'DURATION:P3D'])).toMatchObject({
      startsOn: '2027-03-01',
      endsOn: '2027-03-04',
    });
    expect(only(['UID:e', 'DTSTART;VALUE=DATE:20270301', 'DURATION:P1W'])).toMatchObject({
      startsOn: '2027-03-01',
      endsOn: '2027-03-08',
    });
    expect(only(['UID:f', 'DTSTART:20270301T220000Z', 'DURATION:PT2H'])).toMatchObject({
      startsOn: '2027-03-01',
      endsOn: '2027-03-02',
    });
  });

  it('skips events it cannot use, says why, and keeps the rest', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20270301',
      'DTEND;VALUE=DATE:20270302',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:no-start',
      'DTEND;VALUE=DATE:20270302',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:impossible-date',
      'DTSTART;VALUE=DATE:20270230',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:backwards',
      'DTSTART;VALUE=DATE:20270310',
      'DTEND;VALUE=DATE:20270305',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:repeating',
      'DTSTART;VALUE=DATE:20270601',
      'DTEND;VALUE=DATE:20270602',
      'RRULE:FREQ=WEEKLY;COUNT=10',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:good',
      'DTSTART;VALUE=DATE:20270701',
      'DTEND;VALUE=DATE:20270703',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseCalendar(text);
    expect(parsed.events.map((item) => item.uid)).toEqual(['repeating', 'good']);
    expect(parsed.problems).toEqual([
      { uid: null, message: expect.stringMatching(/no UID/) },
      { uid: 'no-start', message: expect.stringMatching(/DTSTART/) },
      { uid: 'impossible-date', message: expect.stringMatching(/DTSTART/) },
      { uid: 'backwards', message: expect.stringMatching(/ends before/) },
      { uid: 'repeating', message: expect.stringMatching(/first occurrence/) },
    ]);
  });

  it('returns nothing for text that is not a calendar', () => {
    expect(parseCalendar('')).toEqual({ prodId: null, name: null, events: [], problems: [] });
    expect(parseCalendar('<html><body>Sign in</body></html>').events).toEqual([]);
    expect(
      parseCalendar('BEGIN:VEVENT\r\nUID:x\r\nDTSTART;VALUE=DATE:20270301\r\nEND:VEVENT').events,
    ).toEqual([]);
  });
});
