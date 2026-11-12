import 'server-only';
import { randomInt } from 'node:crypto';
import { isPgError, PG, withSavepoint, type Tx } from './sql';

// References are what a guest reads out over the phone: SH-7K3Q9D for an
// enquiry, SR-4M8T2X for a reservation. The prefix tells the owner which list to
// look in. The six characters after it come from an alphabet with no pairs that
// look or sound alike when written down or read aloud:
//   no 0 or O, no 1 or I or L, and no U (too close to V in handwriting).
// 30 symbols, six places: about 729 million references of each kind.

export const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const REFERENCE_LENGTH = 6;

export type ReferenceKind = 'enquiry' | 'reservation';

export const REFERENCE_PREFIX: Readonly<Record<ReferenceKind, string>> = {
  enquiry: 'SH',
  reservation: 'SR',
};

const UNIQUE_CONSTRAINT: Readonly<Record<ReferenceKind, string>> = {
  enquiry: 'enquiries_reference_key',
  reservation: 'reservations_reference_key',
};

const REFERENCE_PATTERN: Readonly<Record<ReferenceKind, RegExp>> = {
  enquiry: new RegExp(`^SH-[${REFERENCE_ALPHABET}]{${REFERENCE_LENGTH}}$`),
  reservation: new RegExp(`^SR-[${REFERENCE_ALPHABET}]{${REFERENCE_LENGTH}}$`),
};

const DEFAULT_ATTEMPTS = 6;

/** A new random reference. Uniqueness is the database's job: see `withUniqueReference`. */
export function generateReference(kind: ReferenceKind): string {
  let body = '';
  for (let index = 0; index < REFERENCE_LENGTH; index += 1) {
    // randomInt draws from the operating system's generator without modulo bias.
    body += REFERENCE_ALPHABET.charAt(randomInt(REFERENCE_ALPHABET.length));
  }
  return `${REFERENCE_PREFIX[kind]}-${body}`;
}

/** True when the text has the shape of a reference this module generates. */
export function isReference(value: unknown, kind?: ReferenceKind): value is string {
  if (typeof value !== 'string') return false;
  if (kind) return REFERENCE_PATTERN[kind].test(value);
  return REFERENCE_PATTERN.enquiry.test(value) || REFERENCE_PATTERN.reservation.test(value);
}

/**
 * Tidies a reference as a person types it (`sh 7k3q9d`, `SR4M8T2X`) into its
 * stored form, or returns null when it cannot be one. Useful before a lookup.
 */
export function normaliseReference(input: string): string | null {
  const compact = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const candidate = `${compact.slice(0, 2)}-${compact.slice(2)}`;
  return isReference(candidate) ? candidate : null;
}

/** Which kind of record a reference names, from its prefix; null when it is not a reference. */
export function referenceKind(reference: string): ReferenceKind | null {
  if (isReference(reference, 'enquiry')) return 'enquiry';
  if (isReference(reference, 'reservation')) return 'reservation';
  return null;
}

/**
 * Runs `insert` with a fresh reference and, when the database answers that the
 * reference is already taken (unique violation on the reference column), tries
 * again with another one.
 *
 * Each try runs in its own savepoint: a unique violation would otherwise leave
 * the whole transaction unusable. Any other error is passed on untouched.
 */
export async function withUniqueReference<T>(
  tx: Tx,
  kind: ReferenceKind,
  insert: (reference: string, sp: Tx) => Promise<T>,
  options: { generate?: () => string; maxAttempts?: number } = {},
): Promise<T> {
  const generate = options.generate ?? (() => generateReference(kind));
  const maxAttempts = options.maxAttempts ?? DEFAULT_ATTEMPTS;
  for (let attempt = 1; ; attempt += 1) {
    const reference = generate();
    try {
      return await withSavepoint(tx, (sp) => insert(reference, sp));
    } catch (error) {
      if (!isPgError(error, PG.uniqueViolation, UNIQUE_CONSTRAINT[kind])) throw error;
      if (attempt >= maxAttempts) {
        throw new Error(
          `Could not find an unused ${kind} reference in ${maxAttempts} attempts. Try again.`,
          { cause: error },
        );
      }
    }
  }
}
