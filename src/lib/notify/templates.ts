// The four messages the site sends, as a subject, a plain-text body and a simple
// HTML body.
//
// Every statement in them is either supplied by the caller (the guest's own
// details, the owner's own entries) or comes from src/content/site.ts. They say
// nothing about prices, timings or facilities that the caller did not pass in.
//
// The outbox stores the plain-text body only, so the text is the single source
// and the HTML is always produced from it by `htmlFromText`. For that to give a
// tidy result the text follows three conventions:
//
//   * blocks are separated by one empty line;
//   * a block whose lines all start with two spaces is a list of details,
//     one "  Label: value" per line (rendered as a table);
//   * a block whose lines all start with ">" is quoted free text, such as the
//     guest's message (rendered as a quotation).
//
// Single-line values are flattened before they are placed, and free text is
// always quoted, so nothing a guest types can start a block of its own.
// `htmlFromText` escapes every character it copies.

import { site } from '@/content/site';
import {
  daysBetween,
  formatLongDate,
  formatShortDate,
  type DateOnly,
} from '@/lib/channels/date-only';

export interface RenderedMessage {
  subject: string;
  text: string;
  html: string;
}

interface StayDetails {
  /** `SH-…` for an enquiry, `SR-…` for a reservation. */
  reference: string;
  guestName: string;
  checkIn: DateOnly;
  /** Departure day, exclusive. */
  checkOut: DateOnly;
  adults: number;
  children: number;
}

export interface EnquiryOwnerMessage extends StayDetails {
  unitsRequested: number;
  guestEmail: string | null;
  guestPhone: string | null;
  /** The room journey the guest came from, in words (for example "The Timber Room"). */
  preferredRoom: string | null;
  message: string | null;
  /** Address of the enquiry in the dashboard. */
  dashboardUrl: string | null;
}

export interface EnquiryAckMessage extends StayDetails {
  unitsRequested: number;
}

export interface ReservationConfirmedMessage extends StayDetails {
  /** How many villas are held. */
  unitCount: number;
  /** The amount the owner quoted, when one was entered. */
  quotedTotal?: { amountMinor: number; currency: string } | null;
  /** 'HH:MM' from the property settings, once the owner has confirmed them. */
  checkInTime?: string | null;
  checkOutTime?: string | null;
  /** Anything the owner wants to add for the guest. */
  noteForGuest?: string | null;
}

export interface ReservationCancelledMessage extends StayDetails {
  noteForGuest?: string | null;
}

const MAX_LINE_VALUE = 200;
const MAX_FREE_TEXT = 4000;
const MAX_SUBJECT = 150;

// Control characters, and the characters that reverse the direction of the text
// after them (used to disguise what a line says). Joiners are left alone:
// Indian scripts need them.
const UNSAFE = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu;

/** Flattens a value to one trimmed line: no line breaks, tabs or control characters. */
function oneLine(value: string, max: number = MAX_LINE_VALUE): string {
  return value.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function paragraph(text: string): string {
  return text.trim();
}

function details(rows: [label: string, value: string | null | undefined][]): string {
  return rows
    .filter((row): row is [string, string] => typeof row[1] === 'string' && oneLine(row[1]) !== '')
    .map(([label, value]) => `  ${label}: ${oneLine(value)}`)
    .join('\n');
}

function quote(text: string): string {
  return text
    .replace(/\r\n|\r/g, '\n')
    .replace(UNSAFE, (character) => (character === '\n' ? '\n' : ' '))
    .trim()
    .slice(0, MAX_FREE_TEXT)
    .split('\n')
    .map((line) => (line.trim() === '' ? '>' : `> ${line.trimEnd()}`))
    .join('\n');
}

function body(blocks: (string | null | false | undefined)[]): string {
  return `${blocks.filter((block): block is string => Boolean(block)).join('\n\n')}\n`;
}

function subject(text: string): string {
  return oneLine(text, MAX_SUBJECT);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function guestsLine(adults: number, children: number): string {
  const grownUps = plural(adults, 'adult', 'adults');
  return children > 0 ? `${grownUps}, ${plural(children, 'child', 'children')}` : grownUps;
}

function nightsLine(checkIn: DateOnly, checkOut: DateOnly): string {
  return String(daysBetween(checkIn, checkOut));
}

/** '13:00' or '13:00:00' as '1:00 pm'. Null for anything else. */
function clockTime(value: string | null | undefined): string | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value ?? '');
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = match[2];
  if (hour > 23 || Number(minute) > 59) return null;
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${minute} ${hour < 12 ? 'am' : 'pm'}`;
}

/** 1200000 paise as 'Rs 12,000'. Other currencies keep their code. */
function money(amountMinor: number, currency: string): string {
  const whole = amountMinor % 100 === 0;
  const amount = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amountMinor / 100);
  return `${currency === 'INR' ? 'Rs' : oneLine(currency, 3)} ${amount}`;
}

const phones = site.contact.phones.map((phone) => phone.display).join(' or ');
const addressLine = site.address.lines.slice(1).join(', ');

function stayRows(stay: StayDetails): [string, string][] {
  return [
    ['Arriving', formatLongDate(stay.checkIn)],
    ['Leaving', formatLongDate(stay.checkOut)],
    ['Nights', nightsLine(stay.checkIn, stay.checkOut)],
    ['Guests', guestsLine(stay.adults, stay.children)],
  ];
}

function signature(): string {
  return ['Warm regards,', site.name, addressLine, `Phone: ${phones}`].join('\n');
}

function greeting(name: string): string {
  const guest = oneLine(name, 120);
  return guest ? `Dear ${guest},` : 'Hello,';
}

function finish(subjectLine: string, text: string): RenderedMessage {
  return { subject: subjectLine, text, html: htmlFromText(text, subjectLine) };
}

/** To the owner: a new enquiry has arrived from the website. */
export function enquiryReceivedOwner(enquiry: EnquiryOwnerMessage): RenderedMessage {
  const guest = oneLine(enquiry.guestName, 120);
  const subjectLine = subject(
    `New enquiry ${enquiry.reference}: ${formatShortDate(enquiry.checkIn)} to ${formatShortDate(enquiry.checkOut)}, ${guest}`,
  );
  const text = body([
    paragraph('A new enquiry has arrived from the website.'),
    details([
      ['Reference', enquiry.reference],
      ['Guest', guest],
      ['Phone', enquiry.guestPhone],
      ['Email', enquiry.guestEmail],
      ...stayRows(enquiry),
      ['Villas asked for', String(enquiry.unitsRequested)],
      ['Came from the page', enquiry.preferredRoom],
    ]),
    enquiry.message?.trim() ? `Their message:\n\n${quote(enquiry.message)}` : null,
    enquiry.dashboardUrl
      ? paragraph(`Open it in the dashboard:\n${oneLine(enquiry.dashboardUrl, 500)}`)
      : null,
    paragraph(
      'No nights are held for an enquiry. Reply to the guest, and if you can take the booking, convert the enquiry into a reservation in the dashboard.',
    ),
    [`${site.name} website`, `Guests are shown these numbers: ${phones}`].join('\n'),
  ]);
  return finish(subjectLine, text);
}

/** To the guest: we have your enquiry; it is not a booking yet. */
export function enquiryAckGuest(enquiry: EnquiryAckMessage): RenderedMessage {
  const subjectLine = subject(`We have your enquiry ${enquiry.reference} | ${site.name}`);
  const text = body([
    greeting(enquiry.guestName),
    paragraph(
      `Thank you for writing to ${site.name}. Your enquiry has reached us, and we will get back to you to confirm whether your dates are available.`,
    ),
    details([
      ['Reference', enquiry.reference],
      ...stayRows(enquiry),
      ['Villas asked for', String(enquiry.unitsRequested)],
    ]),
    paragraph(
      'This is an acknowledgement, not a booking. Nothing is held for these dates until we have confirmed it with you.',
    ),
    paragraph(
      `If your plans change, or you would like to speak to us sooner, call ${phones} and mention your reference.`,
    ),
    signature(),
  ]);
  return finish(subjectLine, text);
}

/** To the guest: the stay is confirmed. */
export function reservationConfirmedGuest(
  reservation: ReservationConfirmedMessage,
): RenderedMessage {
  const subjectLine = subject(
    `Your stay is confirmed: ${reservation.reference}, from ${formatShortDate(reservation.checkIn)} | ${site.name}`,
  );
  const quoted = reservation.quotedTotal;
  const text = body([
    greeting(reservation.guestName),
    paragraph(`Your stay at ${site.name} is confirmed. We look forward to having you with us.`),
    details([
      ['Reference', reservation.reference],
      ...stayRows(reservation),
      ['Villas', String(reservation.unitCount)],
      ['Check-in from', clockTime(reservation.checkInTime)],
      ['Check-out by', clockTime(reservation.checkOutTime)],
      ['Amount quoted', quoted ? money(quoted.amountMinor, quoted.currency) : null],
    ]),
    reservation.noteForGuest?.trim()
      ? `A note from us:\n\n${quote(reservation.noteForGuest)}`
      : null,
    paragraph(`You will find us at ${addressLine}.\nMap: ${site.mapsSearchUrl}`),
    paragraph(
      `If you need to change or cancel your stay, or have a question before you travel, call ${phones} and mention your reference.`,
    ),
    signature(),
  ]);
  return finish(subjectLine, text);
}

/** To the guest: the reservation has been cancelled. */
export function reservationCancelledGuest(
  reservation: ReservationCancelledMessage,
): RenderedMessage {
  const subjectLine = subject(
    `Your reservation ${reservation.reference} has been cancelled | ${site.name}`,
  );
  const text = body([
    greeting(reservation.guestName),
    paragraph(
      `Your reservation at ${site.name} has been cancelled, and nothing is held for you on these dates any more.`,
    ),
    details([['Reference', reservation.reference], ...stayRows(reservation)]),
    reservation.noteForGuest?.trim()
      ? `A note from us:\n\n${quote(reservation.noteForGuest)}`
      : null,
    paragraph(
      `If you did not expect this, or would like to ask about other dates, call ${phones} and mention your reference.`,
    ),
    signature(),
  ]);
  return finish(subjectLine, text);
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Makes any text safe to place in HTML content or in a quoted attribute. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

const STYLE = {
  body: 'margin:0;padding:0;background:#f7f3ea;',
  page: 'max-width:560px;margin:0 auto;padding:24px 20px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#0d1712;',
  brand:
    'margin:0 0 20px;font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#2f5a41;',
  paragraph: 'margin:0 0 16px;',
  table: 'margin:0 0 16px;border-collapse:collapse;width:100%;',
  label:
    'padding:6px 12px 6px 0;vertical-align:top;white-space:nowrap;color:#2f5a41;font-weight:normal;text-align:left;',
  value: 'padding:6px 0;vertical-align:top;',
  quote: 'margin:0 0 16px;padding:8px 14px;border-left:3px solid #c5a332;background:#ffffff;',
} as const;

function isQuoteLine(line: string): boolean {
  return line === '>' || line.startsWith('> ');
}

function isDetailLine(line: string): boolean {
  return line.startsWith('  ') && line.includes(': ');
}

function blockToHtml(block: string): string {
  const lines = block.split('\n');
  if (lines.every(isQuoteLine)) {
    const inner = lines.map((line) => escapeHtml(line.slice(2))).join('<br>');
    return `<blockquote style="${STYLE.quote}">${inner}</blockquote>`;
  }
  if (lines.every(isDetailLine)) {
    const rows = lines.map((line) => {
      const text = line.trim();
      const split = text.indexOf(': ');
      const label = escapeHtml(text.slice(0, split));
      const value = escapeHtml(text.slice(split + 2));
      return `<tr><th scope="row" style="${STYLE.label}">${label}</th><td style="${STYLE.value}">${value}</td></tr>`;
    });
    return [`<table style="${STYLE.table}">`, ...rows, '</table>'].join('\n');
  }
  return `<p style="${STYLE.paragraph}">${lines.map(escapeHtml).join('<br>')}</p>`;
}

/**
 * The HTML body for a plain-text body written to the conventions at the top of
 * this file. Every character taken from `text` and `title` is escaped; the only
 * markup in the result is what this function writes itself. The dispatcher
 * calls it on the stored text, so what is sent always matches what the
 * dashboard shows.
 */
export function htmlFromText(text: string, title: string): string {
  const blocks = text
    .replace(/\r\n|\r/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.replace(/\n+$/, ''))
    .filter((block) => block.trim() !== '');
  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(site.locale)}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '</head>',
    `<body style="${STYLE.body}">`,
    `<div style="${STYLE.page}">`,
    `<p style="${STYLE.brand}">${escapeHtml(site.name)}</p>`,
    ...blocks.map(blockToHtml),
    '</div>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
