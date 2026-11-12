// iCalendar (RFC 5545) for all-day events: a serialiser and a parser, both pure.
//
// This is the format calendar-feed synchronisation uses: each side publishes a
// feed of the nights it holds and reads the other's. Phase 1 serves no feed and
// fetches none; this module only turns events into text and text into events.
//
// Events here are date-only. DTEND is exclusive in iCalendar, exactly like
// `ends_on` in app.stay_allocations, so dates map across without adjustment.

import { addDays, fromCompactDate, isDateOnly, toCompactDate, type DateOnly } from './date-only';

export type IcalEventStatus = 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';

export interface IcalEvent {
  uid: string;
  /** First day (DTSTART). */
  startsOn: DateOnly;
  /** Exclusive end (DTEND). */
  endsOn: DateOnly;
  summary: string | null;
  description: string | null;
  status: IcalEventStatus | null;
}

export interface IcalCalendar {
  /** PRODID: who produced the calendar, for example `-//Siri Homestay//Availability//EN`. */
  prodId: string;
  /** Shown by calendar applications as the calendar's name (X-WR-CALNAME). */
  name: string | null;
  events: IcalEvent[];
}

export interface IcalProblem {
  /** UID of the event concerned, when it had one. */
  uid: string | null;
  message: string;
}

export interface ParsedCalendar {
  prodId: string | null;
  name: string | null;
  events: IcalEvent[];
  /** Events that were skipped or read with a caveat, and why. */
  problems: IcalProblem[];
}

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const MAX_PARSED_EVENTS = 10_000;
const encoder = new TextEncoder();

function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_match, character: string) =>
    character === 'n' || character === 'N' ? '\n' : character,
  );
}

/**
 * Folds a content line so that no physical line is longer than 75 octets.
 * Continuation lines begin with one space, which counts towards their 75. A
 * multi-byte character is never split.
 */
function foldLine(line: string): string {
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;
  const pieces: string[] = [];
  let piece = '';
  let octets = 0;
  let room = MAX_LINE_OCTETS;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (octets + size > room) {
      pieces.push(piece);
      piece = '';
      octets = 0;
      room = MAX_LINE_OCTETS - 1;
    }
    piece += character;
    octets += size;
  }
  pieces.push(piece);
  return pieces.join(`${CRLF} `);
}

function utcStamp(moment: Date): string {
  if (Number.isNaN(moment.getTime())) {
    throw new Error('iCalendar: dtstamp is not a valid date.');
  }
  return `${moment.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
}

function assertSerialisable(event: IcalEvent): void {
  if (event.uid.trim() === '' || /\p{Cc}/u.test(event.uid)) {
    throw new Error('iCalendar: every event needs a UID without control characters.');
  }
  if (!isDateOnly(event.startsOn) || !isDateOnly(event.endsOn)) {
    throw new Error(`iCalendar: event ${event.uid} needs calendar dates (YYYY-MM-DD).`);
  }
  if (event.endsOn <= event.startsOn) {
    throw new Error(`iCalendar: event ${event.uid} must end after it starts.`);
  }
}

/**
 * Writes a calendar as iCalendar text: CRLF line ends, lines folded at 75
 * octets, text values escaped, all-day events with an exclusive DTEND.
 *
 * `dtstamp` is supplied by the caller and used for every event, so the same
 * input always produces the same text.
 */
export function serializeCalendar(calendar: IcalCalendar, options: { dtstamp: Date }): string {
  const stamp = utcStamp(options.dtstamp);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${escapeText(calendar.prodId)}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  if (calendar.name) lines.push(`X-WR-CALNAME:${escapeText(calendar.name)}`);

  for (const event of calendar.events) {
    assertSerialisable(event);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeText(event.uid)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${toCompactDate(event.startsOn)}`,
      `DTEND;VALUE=DATE:${toCompactDate(event.endsOn)}`,
    );
    if (event.summary) lines.push(`SUMMARY:${escapeText(event.summary)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.status) lines.push(`STATUS:${event.status}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

interface ContentLine {
  name: string;
  value: string;
}

/** Joins folded lines back together. Accepts CRLF, LF or CR line ends. */
function unfold(text: string): string[] {
  const physical = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const logical: string[] = [];
  for (const line of physical) {
    const last = logical.length - 1;
    if ((line.startsWith(' ') || line.startsWith('\t')) && last >= 0) {
      logical[last] = `${logical[last]}${line.slice(1)}`;
    } else if (line !== '') {
      logical.push(line);
    }
  }
  return logical;
}

/** Splits `NAME;PARAM=x:value` at the first colon that is not inside a quoted parameter. */
function parseContentLine(line: string): ContentLine | null {
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      quoted = !quoted;
    } else if (character === ':' && !quoted) {
      const head = line.slice(0, index);
      const semicolon = head.indexOf(';');
      const rawName = semicolon >= 0 ? head.slice(0, semicolon) : head;
      // "group.NAME" is allowed by the RFC: keep the name.
      const name = rawName.slice(rawName.lastIndexOf('.') + 1).toUpperCase();
      if (!/^[A-Z0-9-]+$/.test(name)) return null;
      return { name, value: line.slice(index + 1) };
    }
  }
  return null;
}

/** The calendar day of a DATE or DATE-TIME value, as written (no time-zone conversion). */
function dayOf(value: string): DateOnly | null {
  const match = /^(\d{8})(?:T\d{6}Z?)?$/i.exec(value.trim());
  return match?.[1] ? fromCompactDate(match[1]) : null;
}

/** Whole days in a DURATION value such as P3D or P1W; anything shorter counts as one day. */
function durationDays(value: string): number | null {
  const match = /^\+?P(?:(\d+)W|(\d+)D)?(?:T[\dHMS]+)?$/i.exec(value.trim());
  if (!match) return null;
  if (match[1]) return Number(match[1]) * 7;
  if (match[2]) return Math.max(1, Number(match[2]));
  return 1;
}

function isStatus(value: string): value is IcalEventStatus {
  return value === 'CONFIRMED' || value === 'TENTATIVE' || value === 'CANCELLED';
}

function buildEvent(
  properties: Map<string, string>,
): { event: IcalEvent; note: string | null } | { event: null; note: string } {
  const uid = unescapeText(properties.get('UID') ?? '').trim();
  if (uid === '') return { event: null, note: 'Skipped an event that has no UID.' };

  const startText = properties.get('DTSTART');
  const startsOn = startText ? dayOf(startText) : null;
  if (!startsOn) return { event: null, note: 'Skipped: DTSTART is missing or not a date.' };

  let endsOn: DateOnly | null = null;
  const endText = properties.get('DTEND');
  const durationText = properties.get('DURATION');
  if (endText) {
    endsOn = dayOf(endText);
    if (!endsOn) return { event: null, note: 'Skipped: DTEND is not a date.' };
  } else if (durationText) {
    const days = durationDays(durationText);
    if (days === null) return { event: null, note: 'Skipped: DURATION could not be read.' };
    endsOn = addDays(startsOn, days);
  }
  // No end, or an end on the start day (a timed event within one day): one day.
  if (!endsOn || endsOn <= startsOn) {
    if (endsOn && endsOn < startsOn) {
      return { event: null, note: 'Skipped: the event ends before it starts.' };
    }
    endsOn = addDays(startsOn, 1);
  }

  const status = (properties.get('STATUS') ?? '').trim().toUpperCase();
  const summary = properties.get('SUMMARY');
  const description = properties.get('DESCRIPTION');
  return {
    event: {
      uid,
      startsOn,
      endsOn,
      summary: summary === undefined ? null : unescapeText(summary),
      description: description === undefined ? null : unescapeText(description),
      status: isStatus(status) ? status : null,
    },
    note: properties.has('RRULE')
      ? 'This event repeats (RRULE). Only its first occurrence was read.'
      : null,
  };
}

/**
 * Reads iCalendar text into date-only events. It is tolerant: folded lines, LF
 * line ends, unknown properties and components (alarms, time zones) are
 * accepted and ignored, and date-times are reduced to the day they are written
 * with. An event that cannot be used is skipped and reported in `problems`; the
 * rest of the calendar is still returned.
 */
export function parseCalendar(text: string): ParsedCalendar {
  const result: ParsedCalendar = { prodId: null, name: null, events: [], problems: [] };
  const open: string[] = [];
  let properties: Map<string, string> | null = null;

  for (const line of unfold(text)) {
    const content = parseContentLine(line);
    if (!content) continue;
    const { name, value } = content;
    const component = value.trim().toUpperCase();

    if (name === 'BEGIN') {
      open.push(component);
      if (component === 'VEVENT' && open.length === 2 && open[0] === 'VCALENDAR') {
        properties = new Map();
      }
      continue;
    }
    if (name === 'END') {
      const closing = open.lastIndexOf(component);
      if (closing < 0) continue;
      const closesEvent = component === 'VEVENT' && closing === 1 && properties !== null;
      open.length = closing;
      if (closesEvent && properties) {
        if (result.events.length >= MAX_PARSED_EVENTS) {
          result.problems.push({
            uid: null,
            message: `Stopped after ${MAX_PARSED_EVENTS} events: the rest of the calendar was not read.`,
          });
          return result;
        }
        const built = buildEvent(properties);
        if (built.event) result.events.push(built.event);
        if (built.note) {
          const uid =
            built.event?.uid ?? (unescapeText(properties.get('UID') ?? '').trim() || null);
          result.problems.push({ uid, message: built.note });
        }
        properties = null;
      }
      continue;
    }

    const top = open[open.length - 1];
    if (top === 'VEVENT' && open.length === 2 && properties) {
      // The first value wins: a property that may appear once is not replaced by a stray repeat.
      if (!properties.has(name)) properties.set(name, value);
    } else if (top === 'VCALENDAR' && open.length === 1) {
      if (name === 'PRODID') result.prodId = unescapeText(value);
      if (name === 'X-WR-CALNAME') result.name = unescapeText(value);
    }
  }
  return result;
}
