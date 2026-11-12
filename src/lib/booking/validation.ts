// Building blocks for validating input at the service boundary with Zod, and
// the bridge from a Zod failure to a ValidationError whose messages a form can
// show under each field.
//
// Pure: safe to import anywhere.

import { z } from 'zod';
import { isValidDate } from '@/lib/dates';
import { isPlausiblePhone } from './contact';
import { ValidationError, type FieldErrors } from './errors';
import { MAX_UNITS_PER_REQUEST } from './rules';

/** Turns Zod issues into messages by dotted field path. */
export function issuesToFieldErrors(issues: readonly z.core.$ZodIssue[]): {
  fieldErrors: FieldErrors;
  formErrors: string[];
} {
  const fieldErrors: FieldErrors = {};
  const formErrors: string[] = [];
  for (const issue of issues) {
    if (issue.path.length === 0) {
      if (!formErrors.includes(issue.message)) formErrors.push(issue.message);
      continue;
    }
    const key = issue.path.map(String).join('.');
    const messages = (fieldErrors[key] ??= []);
    if (!messages.includes(issue.message)) messages.push(issue.message);
  }
  return { fieldErrors, formErrors };
}

/** Parses `input` with `schema`, or throws a ValidationError carrying every message. */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const { fieldErrors, formErrors } = issuesToFieldErrors(result.error.issues);
  throw new ValidationError(fieldErrors, formErrors);
}

/** Merges two sets of field messages, keeping the order and dropping repeats. */
export function mergeFieldErrors(target: FieldErrors, extra: FieldErrors): FieldErrors {
  for (const [field, messages] of Object.entries(extra)) {
    const existing = (target[field] ??= []);
    for (const message of messages) {
      if (!existing.includes(message)) existing.push(message);
    }
  }
  return target;
}

/** Throws a ValidationError when any message was collected. */
export function throwIfFieldErrors(fieldErrors: FieldErrors): void {
  if (Object.keys(fieldErrors).length > 0) throw new ValidationError(fieldErrors);
}

function blankToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

function blankToUndefined(value: unknown): unknown {
  return value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value;
}

/** A required line of text, trimmed. */
export function requiredText(options: { label: string; min?: number; max: number }) {
  const { label, max } = options;
  const min = options.min ?? 1;
  return z
    .string({ error: `Enter ${label}.` })
    .trim()
    .superRefine((value, context) => {
      // One message at a time: an empty field is "missing", not also "too short".
      if (value.length === 0) {
        context.addIssue({ code: 'custom', message: `Enter ${label}.` });
      } else if (value.length < min) {
        context.addIssue({
          code: 'custom',
          message: `Enter ${label} (at least ${min} characters).`,
        });
      } else if (value.length > max) {
        context.addIssue({
          code: 'custom',
          message: `Keep ${label} to ${max} characters or fewer.`,
        });
      }
    });
}

/**
 * Optional text for a field that is being created: absent, null and blank all
 * come out as null.
 */
export function optionalText(options: { label: string; max: number }) {
  return z
    .preprocess(
      blankToNull,
      z
        .string({ error: `Enter ${options.label} as text.` })
        .trim()
        .max(options.max, `Keep ${options.label} to ${options.max} characters or fewer.`)
        .nullable()
        .optional(),
    )
    .transform((value) => value ?? null);
}

/**
 * Optional text for a field that is being edited: absent means "leave as it
 * is", null or blank means "clear it".
 */
export function patchText(options: { label: string; max: number }) {
  return z.preprocess(
    blankToNull,
    z
      .string({ error: `Enter ${options.label} as text.` })
      .trim()
      .max(options.max, `Keep ${options.label} to ${options.max} characters or fewer.`)
      .nullable()
      .optional(),
  );
}

/** A whole number within limits. */
export function wholeNumber(options: {
  label: string;
  min: number;
  max: number;
  /** Message when the number is below `min`; a default is built from the label. */
  tooSmall?: string;
  /** Message when the number is above `max`; a default is built from the label. */
  tooBig?: string;
}) {
  const { label, min, max } = options;
  const invalid = `Enter ${label} as a whole number.`;
  return z
    .number({ error: invalid })
    .int(invalid)
    .min(min, options.tooSmall ?? `${capitalise(label)} must be at least ${min}.`)
    .max(max, options.tooBig ?? `${capitalise(label)} must be ${max} or fewer.`);
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A calendar day, `'YYYY-MM-DD'`. */
export function calendarDate(label: string) {
  return z
    .string({ error: `Choose ${label}.` })
    .trim()
    .superRefine((value, context) => {
      if (value === '') {
        context.addIssue({ code: 'custom', message: `Choose ${label}.` });
      } else if (!isValidDate(value)) {
        context.addIssue({
          code: 'custom',
          message: `Enter ${label} as a real date, for example 2027-02-14.`,
        });
      }
    });
}

/** The id of a record. Upper-case input is accepted and lower-cased, as the database stores it. */
export function recordId(label: string) {
  return z.uuid({ error: `Choose ${label}.` }).toLowerCase();
}

/** One or more distinct unit ids. */
export function unitIdList() {
  return z
    .array(recordId('a villa'), { error: 'Choose at least one villa.' })
    .min(1, 'Choose at least one villa.')
    .max(MAX_UNITS_PER_REQUEST, `Choose ${MAX_UNITS_PER_REQUEST} villas or fewer.`)
    .refine((ids) => new Set(ids).size === ids.length, 'The same villa was chosen twice.');
}

/** A whole number that falls back to `fallback` when it is absent or null. */
export function wholeNumberOr(fallback: number, options: Parameters<typeof wholeNumber>[0]) {
  return z.preprocess((value) => value ?? undefined, wholeNumber(options).default(fallback));
}

/** An email address as typed; blank, null and absent come out as undefined. */
export function optionalEmail() {
  return z.preprocess(
    blankToUndefined,
    z
      .string({ error: 'Enter an email address.' })
      .trim()
      .max(254, 'That email address is too long.')
      .pipe(z.email('Enter an email address like name@example.com.'))
      .optional(),
  );
}

/** A phone number as typed; blank, null and absent come out as undefined. */
export function optionalPhone() {
  return z.preprocess(
    blankToUndefined,
    z
      .string({ error: 'Enter a phone number.' })
      .trim()
      .max(32, 'That phone number is too long.')
      .refine(
        isPlausiblePhone,
        'Enter a phone number with its STD or country code, for example +91 98765 43210.',
      )
      .optional(),
  );
}

/** A code such as `villa-3`: lower-case words joined by hyphens. */
export function hyphenCode(label: string) {
  return z
    .string({ error: `Enter ${label}.` })
    .trim()
    .min(1, `Enter ${label}.`)
    .max(40, `Keep ${label} to 40 characters or fewer.`)
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      `Use lower-case letters, digits and hyphens for ${label}, for example villa-6.`,
    );
}

const CONTACT_REQUIRED =
  'Give a phone number or an email address: at least one is needed to reply.';

/**
 * A guest's contact details (`GuestInput`): a name, and a phone number or an
 * email address. Messages land under `fullName`, `email`, `phone`, `country`;
 * "neither phone nor email" is reported under `phone`. The enquiry and
 * reservation inputs embed it as `guest`, so there the keys are `guest.phone`
 * and so on.
 */
export const guestInputSchema = z
  .object(
    {
      fullName: requiredText({ label: 'a name', min: 2, max: 120 }),
      email: optionalEmail(),
      phone: optionalPhone(),
      country: optionalText({ label: 'the country', max: 60 }),
    },
    { error: 'Enter the guest details.' },
  )
  .superRefine((guest, context) => {
    if (!guest.email && !guest.phone) {
      context.addIssue({ code: 'custom', path: ['phone'], message: CONTACT_REQUIRED });
    }
  });

export type ParsedGuestInput = z.output<typeof guestInputSchema>;
