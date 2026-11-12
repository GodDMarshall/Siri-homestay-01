// Names and limits of the enquiry form.
//
// Pure: imported by the page, the client form, the server code and the tests.
//
// The enquiry page must render when the database cannot be reached, so the bounds
// its inputs offer come from here and not from the property's settings. They
// repeat the defaults of `app.properties` (docs/DATABASE.md, section 7.1). The
// settings themselves are applied on the server when the enquiry is sent; if the
// owner narrows a limit, the visitor is told so in the form with everything they
// typed kept.

import type { EnquiryLimits } from '@/lib/booking/rules';

/** Five villas: the owner's notes of November 2026 (estate fact `villas`, status A). */
export const VILLA_COUNT = 5;

/** What the form's inputs offer. The same numbers as a newly seeded property. */
export const FORM_LIMITS = {
  minNights: 1,
  maxNights: 30,
  bookingWindowDays: 365,
  maxGuestsPerEnquiry: 40,
} as const satisfies EnquiryLimits;

/** The same cap as the booking core puts on an enquiry's message. */
export const MESSAGE_MAX_LENGTH = 2000;
export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 120;
export const PHONE_MAX_LENGTH = 32;
export const EMAIL_MAX_LENGTH = 254;

/** Far above any real group: a guard against a slip of the finger, not a rule of the house. */
export const GUESTS_HARD_MAX = 500;

/** The fields a visitor fills in, in the order of the form. */
export const ENQUIRY_FIELDS = [
  'fullName',
  'phone',
  'email',
  'checkIn',
  'checkOut',
  'adults',
  'children',
  'villas',
  'message',
  'consent',
] as const;

export type EnquiryField = (typeof ENQUIRY_FIELDS)[number];

/** Labels as printed on the form; the error summary and the email fallback reuse them. */
export const FIELD_LABELS: Record<EnquiryField, string> = {
  fullName: 'Your name',
  phone: 'Phone number',
  email: 'Email address',
  checkIn: 'Check-in date',
  checkOut: 'Check-out date',
  adults: 'Adults',
  children: 'Children',
  villas: 'Villas',
  message: 'Anything we should know',
  consent: 'Your agreement',
};

/** The id of each control, so the error summary can link to it. */
export const FIELD_IDS: Record<EnquiryField, string> = {
  fullName: 'enquiry-name',
  phone: 'enquiry-phone',
  email: 'enquiry-email',
  checkIn: 'enquiry-check-in',
  checkOut: 'enquiry-check-out',
  adults: 'enquiry-adults',
  children: 'enquiry-children',
  villas: 'enquiry-villas',
  message: 'enquiry-message',
  consent: 'enquiry-consent',
};

/** Said by the form as soon as the dates are chosen, and again by the server. */
export const CHECK_OUT_ORDER_MESSAGE = 'Check-out must be after check-in.';

/** The booking core's own sentence, so a first check here and its final check read the same. */
export const CHECK_IN_PAST_MESSAGE =
  'Check-in cannot be in the past. Choose today or a later date.';

/** Hidden field carrying the room journey the visitor came from. */
export const ROOM_FIELD = 'room';

/**
 * The trap for form-filling robots: a text field no person sees. The name is
 * deliberately one that browsers and password managers have no saved value for.
 */
export const HONEYPOT_FIELD = 'details_check';

/** Hidden field carrying the signed time at which the form was first shown. */
export const FORM_TOKEN_FIELD = 'formToken';

export const ENQUIRE_PATH = '/enquire';
export const ENQUIRY_SENT_PATH = '/enquire/sent';
