// Normal forms of a guest's phone number and email address, used only to
// recognise a returning guest. What the guest typed is stored beside them and
// is what the dashboard shows.
//
// Pure: safe to import anywhere.

// Every Indian number, mobile or landline with its STD code, has ten digits
// once the trunk "0" is dropped, and the first of them is never 0.
const INDIAN_NATIONAL = /^[1-9]\d{9}$/;

/** Shortest and longest digit count accepted for a phone number (E.164 allows 15). */
export const PHONE_MIN_DIGITS = 7;
export const PHONE_MAX_DIGITS = 15;

const PHONE_CHARACTERS = /^[0-9+().\-\s]+$/;
/** A "+" that comes before the first digit: the number carries its country code. */
const LEADING_PLUS = /^[^0-9+]*\+/;

export function digitsOf(text: string): string {
  return text.replace(/[^0-9]/g, '');
}

/**
 * True when the text could be a phone number: digits with the usual
 * punctuation, and between 7 and 15 digits in all.
 */
export function isPlausiblePhone(raw: string): boolean {
  const text = raw.trim();
  if (!PHONE_CHARACTERS.test(text)) return false;
  const plusSigns = text.split('+').length - 1;
  if (plusSigns > 1 || (plusSigns === 1 && !LEADING_PLUS.test(text))) return false;
  const count = digitsOf(text).length;
  return count >= PHONE_MIN_DIGITS && count <= PHONE_MAX_DIGITS;
}

/**
 * The form a phone number is compared in.
 *
 * - A number written without a country code is read as Indian and becomes
 *   E.164, however it was typed: `98765 43210`, `098765 43210`,
 *   `91 98765 43210`, `+91-98765-43210` and `0091 98765 43210` all give
 *   `+919876543210`. The same holds for a landline with its STD code:
 *   `08262 000 000` and `8262 000000` both give `+918262000000`.
 * - A number written with `+` or `00` and a country code becomes `+` and its
 *   digits (`+44 20 7946 0958` gives `+442079460958`). A guest from abroad has
 *   to give the country code: without it the number is taken for an Indian one.
 * - Anything else with 7 to 15 digits (a short local number, say) keeps its
 *   digits only, so the same number typed twice still matches. It is not E.164
 *   and carries no `+`.
 * - Null when there is nothing usable.
 */
export function normalisePhone(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  const allDigits = digitsOf(text);
  if (allDigits.length < PHONE_MIN_DIGITS || allDigits.length > PHONE_MAX_DIGITS) return null;

  let digits = allDigits;
  let international = LEADING_PLUS.test(text);
  if (!international && digits.startsWith('00')) {
    international = true;
    digits = digits.slice(2);
  }

  if (international) {
    // "+91 (0) 98765 43210": a trunk zero kept after the country code.
    if (digits.startsWith('910') && INDIAN_NATIONAL.test(digits.slice(3))) {
      digits = `91${digits.slice(3)}`;
    }
    if (digits.length >= 8 && !digits.startsWith('0')) return `+${digits}`;
    return allDigits;
  }

  if (INDIAN_NATIONAL.test(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && INDIAN_NATIONAL.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && INDIAN_NATIONAL.test(digits.slice(2))) {
    return `+${digits}`;
  }
  return allDigits;
}

/** The form an email address is compared in: trimmed and lower-case. Null when empty. */
export function normaliseEmail(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase();
  return text === '' ? null : text;
}
