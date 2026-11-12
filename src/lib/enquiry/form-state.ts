// What the server tells the enquiry form after a round trip that did not end in
// a saved enquiry, and the small pure helpers around it.
//
// Pure: imported by the server action, the client form and the tests. The state
// travels to the browser, so it holds only what the visitor typed themselves.
// Nothing here imports the validation library or the room content: this file is
// part of the page's JavaScript.

import { site } from '@/content/site';
import { formatDate, formatNights, isValidDate, nightsBetween } from '@/lib/dates';
import { ENQUIRY_FIELDS, FIELD_LABELS, type EnquiryField } from './constants';
import { EMPTY_ENQUIRY_VALUES, type EnquiryFieldErrors, type EnquiryFormValues } from './values';

export type EnquiryFormStatus =
  /** Nothing has been sent yet. */
  | 'idle'
  /** One or more answers need correcting. */
  | 'invalid'
  /** The page had gone stale; the visitor is asked to send the form again. */
  | 'ask_again'
  /** Too many enquiries for now. */
  | 'limited'
  /** The enquiry could not be saved: the database did not answer. */
  | 'unavailable';

export interface EnquiryFormState {
  status: EnquiryFormStatus;
  /**
   * Counts the answers the server has given. The form watches it to move focus to
   * the summary, also when the second answer says the same as the first.
   */
  attempt: number;
  fieldErrors: EnquiryFieldErrors;
  /** Problems that belong to no single field. */
  formErrors: string[];
  /** Everything the visitor typed, to fill the form again. */
  values: EnquiryFormValues;
  /** The signed token the form carries (see spam-guard.ts). */
  formToken: string;
  /** For `limited`: which limit was reached, and the whole minutes left of it. */
  limit: { scope: 'address' | 'site'; minutes: number } | null;
}

/** The state of a form that is shown for the first time. */
export function initialEnquiryState(
  formToken: string,
  values: Partial<EnquiryFormValues> = {},
): EnquiryFormState {
  return {
    status: 'idle',
    attempt: 0,
    fieldErrors: {},
    formErrors: [],
    values: { ...EMPTY_ENQUIRY_VALUES, ...values },
    formToken,
    limit: null,
  };
}

/** Seconds as whole minutes, never less than one. */
export function minutesFromSeconds(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}

/** "about 1 minute", "about 25 minutes", "about an hour". */
export function describeWait(minutes: number): string {
  if (minutes >= 55) return 'about an hour';
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

// The booking core reports problems under the names of its own input. These are
// the ones a visitor can do something about, and the form field each belongs to.
const BOOKING_FIELD_TO_FORM: Readonly<Record<string, EnquiryField>> = {
  'guest.fullName': 'fullName',
  'guest.phone': 'phone',
  'guest.email': 'email',
  checkIn: 'checkIn',
  checkOut: 'checkOut',
  adults: 'adults',
  children: 'children',
  unitsRequested: 'villas',
  message: 'message',
  consent: 'consent',
};

/**
 * Puts the booking core's messages under the form's own fields. A message about
 * something the visitor cannot see or change (the channel, the room type) becomes
 * a message about the form as a whole.
 */
export function mapBookingErrors(
  fieldErrors: Readonly<Record<string, readonly string[]>>,
  formErrors: readonly string[] = [],
): { fieldErrors: EnquiryFieldErrors; formErrors: string[] } {
  const mapped: EnquiryFieldErrors = {};
  const general: string[] = [...formErrors];
  for (const [key, messages] of Object.entries(fieldErrors)) {
    const first = messages[0];
    if (!first) continue;
    const field = BOOKING_FIELD_TO_FORM[key];
    if (field) {
      mapped[field] ??= first;
    } else if (!general.includes(first)) {
      general.push(first);
    }
  }
  return { fieldErrors: mapped, formErrors: general };
}

/** The fields that carry a message, in the order of the form. */
export function fieldsWithErrors(fieldErrors: EnquiryFieldErrors): EnquiryField[] {
  return ENQUIRY_FIELDS.filter((field) => Boolean(fieldErrors[field]));
}

// Some mail programs refuse a link much longer than this.
const MAX_MAILTO_LENGTH = 1900;
const SHORTENED_NOTE = '[Message shortened to fit. Please add the rest.]';

/** One tidy line of what was typed; a field that was pasted full of text cannot swamp the draft. */
function line(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 160);
}

function stayLines(values: EnquiryFormValues): string[] {
  const checkIn = line(values.checkIn);
  const checkOut = line(values.checkOut);
  const arriving = isValidDate(checkIn) ? formatDate(checkIn) : checkIn;
  const leaving = isValidDate(checkOut) ? formatDate(checkOut) : checkOut;
  const nights =
    isValidDate(checkIn) && isValidDate(checkOut) ? nightsBetween(checkIn, checkOut) : 0;
  return [
    `${FIELD_LABELS.checkIn}: ${arriving}`,
    `${FIELD_LABELS.checkOut}: ${leaving}${nights > 0 ? ` (${formatNights(nights)})` : ''}`,
  ];
}

interface Draft {
  values: EnquiryFormValues;
  /** Title of the room journey the visitor came from, in words. */
  roomTitle: string | null;
}

function draftBody({ values, roomTitle }: Draft, message: string, shortened: boolean): string {
  const lines = [
    `Enquiry for ${site.name}`,
    '',
    `Name: ${line(values.fullName)}`,
    `Phone: ${line(values.phone)}`,
    ...(line(values.email) ? [`Email: ${line(values.email)}`] : []),
    ...stayLines(values),
    `${FIELD_LABELS.adults}: ${line(values.adults)}`,
    `${FIELD_LABELS.children}: ${line(values.children) || '0'}`,
    `${FIELD_LABELS.villas}: ${line(values.villas)}`,
    ...(roomTitle ? [`Room I was looking at: ${line(roomTitle)}`] : []),
    ...(message ? ['', 'Message:', message] : []),
    ...(shortened ? ['', SHORTENED_NOTE] : []),
  ];
  return lines.join('\r\n');
}

function mailtoFor(draft: Draft, message: string, shortened: boolean): string {
  const subject = `Enquiry for ${site.name}`;
  const body = draftBody(draft, message, shortened);
  return `mailto:${site.contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * A mailto: link to the homestay with the visitor's answers already written in
 * the body. Offered when the enquiry could not be saved, so that nothing they
 * typed is lost. A very long message is shortened to keep the link usable; the
 * form itself still holds all of it.
 */
export function enquiryMailtoHref(
  values: EnquiryFormValues,
  roomTitle: string | null = null,
): string {
  const draft: Draft = { values, roomTitle };
  const message = values.message.replace(/\r\n?/g, '\n').trim();
  const whole = mailtoFor(draft, message, false);
  if (whole.length <= MAX_MAILTO_LENGTH) return whole;

  // The longest beginning of the message that still fits.
  let low = 0;
  let high = message.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (mailtoFor(draft, message.slice(0, middle).trimEnd(), true).length <= MAX_MAILTO_LENGTH) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return mailtoFor(draft, message.slice(0, low).trimEnd(), true);
}
