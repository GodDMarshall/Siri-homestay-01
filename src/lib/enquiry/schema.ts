// What the enquiry form posts, and the rules it must meet before anything is saved.
//
// Pure: no database, no clock, no request. The limits that depend on the
// property's settings (how far ahead, how many nights, how many guests) and on
// today's date are applied by the booking core when the enquiry is saved; this
// schema decides only whether the answers are well formed.

import { z } from 'zod';
import { isRoomSlug, type RoomSlug } from '@/content/rooms';
import { isPlausiblePhone } from '@/lib/booking/contact';
import { compareDates, isValidDate, type CalendarDate } from '@/lib/dates';
import {
  CHECK_IN_PAST_MESSAGE,
  CHECK_OUT_ORDER_MESSAGE,
  EMAIL_MAX_LENGTH,
  ENQUIRY_FIELDS,
  FORM_TOKEN_FIELD,
  GUESTS_HARD_MAX,
  HONEYPOT_FIELD,
  MESSAGE_MAX_LENGTH,
  NAME_MAX_LENGTH,
  NAME_MIN_LENGTH,
  PHONE_MAX_LENGTH,
  ROOM_FIELD,
  VILLA_COUNT,
  type EnquiryField,
} from './constants';
import type { EnquiryFieldErrors, EnquiryFormValues } from './values';

/** The answers once they have passed the schema: typed, trimmed, numbers as numbers. */
export interface EnquiryInput {
  fullName: string;
  phone: string;
  email: string | null;
  checkIn: CalendarDate;
  /** Exclusive: the guest does not sleep that night. */
  checkOut: CalendarDate;
  adults: number;
  children: number;
  villas: number;
  message: string | null;
  room: RoomSlug | null;
  consent: true;
}

export const PHONE_FORMAT_MESSAGE =
  'Enter a phone number with its STD or country code, for example +91 98765 43210.';
export const CONSENT_MESSAGE = 'Tick the box to agree before you send your enquiry.';

function fail(context: z.core.$RefinementCtx<unknown>, message: string): never {
  context.addIssue({ code: 'custom', message });
  return z.NEVER;
}

const fullName = z
  .string()
  .transform((value) => value.replace(/\s+/g, ' ').trim())
  .superRefine((value, context) => {
    if (value === '') {
      context.addIssue({ code: 'custom', message: 'Enter your name.' });
    } else if (value.length < NAME_MIN_LENGTH) {
      context.addIssue({
        code: 'custom',
        message: `Enter your full name (at least ${NAME_MIN_LENGTH} letters).`,
      });
    } else if (value.length > NAME_MAX_LENGTH) {
      context.addIssue({
        code: 'custom',
        message: `Keep your name to ${NAME_MAX_LENGTH} characters or fewer.`,
      });
    }
  });

const phone = z
  .string()
  .trim()
  .superRefine((value, context) => {
    if (value === '') {
      context.addIssue({ code: 'custom', message: 'Enter a phone number we can reach you on.' });
    } else if (value.length > PHONE_MAX_LENGTH || !isPlausiblePhone(value)) {
      context.addIssue({ code: 'custom', message: PHONE_FORMAT_MESSAGE });
    }
  });

const emailShape = z.email();

const email = z
  .string()
  .trim()
  .transform((value, context) => {
    if (value === '') return null;
    if (value.length > EMAIL_MAX_LENGTH || !emailShape.safeParse(value).success) {
      return fail(
        context,
        'Enter an email address like name@example.com, or leave this field empty.',
      );
    }
    return value;
  });

function stayDate(which: 'check-in' | 'check-out') {
  return z
    .string()
    .trim()
    .superRefine((value, context) => {
      if (value === '') {
        context.addIssue({ code: 'custom', message: `Choose your ${which} date.` });
      } else if (!isValidDate(value)) {
        context.addIssue({
          code: 'custom',
          message: `Enter your ${which} date as a real date, for example 2027-02-14.`,
        });
      }
    });
}

interface CountRules {
  /** Used when the field is left empty. Without it an empty field is an error. */
  whenEmpty?: number;
  missing: string;
  notANumber: string;
  min: number;
  tooFew: string;
  max: number;
  tooMany: string;
}

/** A whole number typed into a form: "2", " 12 ". Never "2.5", "-1", "1e2" or "two". */
function count(rules: CountRules) {
  return z
    .string()
    .trim()
    .transform((value, context) => {
      if (value === '') {
        return rules.whenEmpty ?? fail(context, rules.missing);
      }
      if (!/^\d{1,6}$/.test(value)) return fail(context, rules.notANumber);
      const number = Number(value);
      if (number < rules.min) return fail(context, rules.tooFew);
      if (number > rules.max) return fail(context, rules.tooMany);
      return number;
    });
}

const LARGE_GROUP = 'For a group this large, please phone us.';

const adults = count({
  missing: 'Enter the number of adults.',
  notANumber: 'Enter the number of adults as a whole number.',
  min: 1,
  tooFew: 'At least one adult is needed.',
  max: GUESTS_HARD_MAX,
  tooMany: LARGE_GROUP,
});

const children = count({
  whenEmpty: 0,
  missing: 'Enter the number of children.',
  notANumber: 'Enter the number of children as a whole number, or 0 for none.',
  min: 0,
  tooFew: 'Enter the number of children as a whole number, or 0 for none.',
  max: GUESTS_HARD_MAX,
  tooMany: LARGE_GROUP,
});

const VILLAS_RANGE = `Choose between 1 and ${VILLA_COUNT} villas.`;

const villas = count({
  missing: VILLAS_RANGE,
  notANumber: VILLAS_RANGE,
  min: 1,
  tooFew: VILLAS_RANGE,
  max: VILLA_COUNT,
  tooMany: `There are ${VILLA_COUNT} villas. ${VILLAS_RANGE}`,
});

const message = z
  .string()
  // A textarea posts line breaks as CR LF, while its own maxlength counts each as one.
  .transform((value) => value.replace(/\r\n?/g, '\n').trim())
  .transform((value, context) => {
    if (value === '') return null;
    if (value.length > MESSAGE_MAX_LENGTH) {
      return fail(
        context,
        `Keep your message to ${MESSAGE_MAX_LENGTH} characters or fewer. It is ${value.length} now.`,
      );
    }
    return value;
  });

// The room is a note for the owner, sent in a hidden field. A value that is not
// one of the room journeys is dropped: the visitor could not correct it anyway.
const room = z
  .string()
  .trim()
  .transform((value): RoomSlug | null => (isRoomSlug(value) ? value : null));

const consent = z.literal(true, { error: CONSENT_MESSAGE });

/** Each field on its own. The one rule that spans two fields is in `parseEnquiryForm`. */
export const enquiryFormSchema = z.object({
  fullName,
  phone,
  email,
  checkIn: stayDate('check-in'),
  checkOut: stayDate('check-out'),
  adults,
  children,
  villas,
  message,
  room,
  consent,
});

export type EnquiryParseResult =
  { success: true; data: EnquiryInput } | { success: false; fieldErrors: EnquiryFieldErrors };

function isEnquiryField(value: unknown): value is EnquiryField {
  return typeof value === 'string' && (ENQUIRY_FIELDS as readonly string[]).includes(value);
}

export interface ParseContext {
  /**
   * Today at the property. When given, a check-in before it is reported at once,
   * together with everything else, and not only when the booking core looks.
   */
  today?: CalendarDate;
}

/**
 * Checks the form. On failure, the first message of each field that needs
 * attention, all of them at once so that nobody has to send the form twice to
 * learn what is wrong.
 */
export function parseEnquiryForm(
  values: EnquiryFormValues,
  context: ParseContext = {},
): EnquiryParseResult {
  const result = enquiryFormSchema.safeParse(values);

  const fieldErrors: EnquiryFieldErrors = {};
  for (const issue of result.success ? [] : result.error.issues) {
    const field = issue.path[0];
    if (isEnquiryField(field) && fieldErrors[field] === undefined) {
      fieldErrors[field] = issue.message;
    }
  }

  // The rules about the two dates together are checked here and not inside the
  // schema: Zod skips a rule on the whole object as soon as any single field
  // has failed, and these messages must not wait for a second round.
  const checkIn = values.checkIn.trim();
  const checkOut = values.checkOut.trim();
  if (
    fieldErrors.checkIn === undefined &&
    context.today !== undefined &&
    isValidDate(checkIn) &&
    compareDates(checkIn, context.today) < 0
  ) {
    fieldErrors.checkIn = CHECK_IN_PAST_MESSAGE;
  }
  if (
    fieldErrors.checkOut === undefined &&
    isValidDate(checkIn) &&
    isValidDate(checkOut) &&
    compareDates(checkOut, checkIn) <= 0
  ) {
    fieldErrors.checkOut = CHECK_OUT_ORDER_MESSAGE;
  }

  if (result.success && Object.keys(fieldErrors).length === 0) {
    return { success: true, data: result.data };
  }
  return { success: false, fieldErrors };
}

/** What a posted form carries besides the visitor's answers. */
export interface RawEnquiryForm {
  values: EnquiryFormValues;
  /** Content of the field no person sees. Anything in it marks the sender as a robot. */
  honeypot: string;
  /** The signed token issued when the form was first shown. */
  formToken: string;
}

function textOf(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/**
 * Reads the form by field name. Unknown fields (React adds its own to a form that
 * posts to a Server Action) are ignored, and a file where text belongs reads as empty.
 */
export function readEnquiryForm(formData: FormData): RawEnquiryForm {
  return {
    values: {
      fullName: textOf(formData, 'fullName'),
      phone: textOf(formData, 'phone'),
      email: textOf(formData, 'email'),
      checkIn: textOf(formData, 'checkIn'),
      checkOut: textOf(formData, 'checkOut'),
      adults: textOf(formData, 'adults'),
      children: textOf(formData, 'children'),
      villas: textOf(formData, 'villas'),
      message: textOf(formData, 'message'),
      room: textOf(formData, ROOM_FIELD),
      consent: textOf(formData, 'consent') !== '',
    },
    honeypot: textOf(formData, HONEYPOT_FIELD),
    formToken: textOf(formData, FORM_TOKEN_FIELD),
  };
}
