import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sessionSecret } from '@/lib/env';

// Two quiet checks that separate people from form-filling robots, without asking
// anyone to solve a puzzle:
//
//  1. A honeypot: a text field no person sees. Anything in it means a program
//     filled the form.
//  2. A minimum fill time. The page carries a token that says when the form was
//     first shown, signed so that it cannot be forged and expiring so that a
//     copied one cannot be replayed for long. A form that comes back within a
//     few seconds was almost certainly not typed by a person, but only almost:
//     it is handed back to be sent once more rather than quietly dropped, so a
//     real guest can never be told "received" when nothing was saved.
//
// The token holds a time and a random value, nothing about the visitor.
// Format: v1.<issued at, milliseconds, base 36>.<random>.<signature>

const VERSION = 'v1';
const PURPOSE = 'siri-homestay:enquiry-form-token';
const MAX_TOKEN_LENGTH = 200;

/** Nobody types a name, a phone number and two dates faster than this. */
export const MIN_FILL_SECONDS = 3;

/** How long a form may stay open before its token is no longer accepted. */
export const TOKEN_MAX_AGE_SECONDS = 4 * 60 * 60;

/** Servers disagree about the time by a little; a token this far "in the future" is still ours. */
const CLOCK_SKEW_SECONDS = 60;

export interface TokenOptions {
  /** For tests. Defaults to SESSION_SECRET. */
  secret?: string;
  /** For tests. Defaults to the current time. */
  now?: Date;
}

// A key of its own, derived from the session secret, so that a signature made
// here can never stand in for a session token and the other way round.
function signingKey(secret: string): Buffer {
  return createHmac('sha256', secret).update(PURPOSE).digest();
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', signingKey(secret)).update(payload).digest('base64url');
}

function tokenFor(issuedAtMs: number, secret: string): string {
  const payload = `${VERSION}.${issuedAtMs.toString(36)}.${randomBytes(9).toString('base64url')}`;
  return `${payload}.${sign(payload, secret)}`;
}

/** A token for a form that is being shown now. */
export function issueFormToken(options: TokenOptions = {}): string {
  const now = options.now ?? new Date();
  return tokenFor(now.getTime(), options.secret ?? sessionSecret());
}

/**
 * A token for a form that goes back to a visitor who has already sent it once
 * (their first token had expired, or could not be read). They have been at the
 * form for a while, so the new token is dated as if it had been shown just long
 * enough ago: sending again at once is not mistaken for a robot.
 */
export function reissueFormToken(options: TokenOptions = {}): string {
  const now = options.now ?? new Date();
  return tokenFor(now.getTime() - MIN_FILL_SECONDS * 1000, options.secret ?? sessionSecret());
}

export type FormTokenVerdict =
  /** Ours, and old enough to have been filled in by a person. */
  | { status: 'ok'; ageSeconds: number }
  /** Ours, but the form came back faster than a person could fill it. */
  | { status: 'too_fast'; ageSeconds: number }
  /** Ours, but the form was open for longer than a token lasts. */
  | { status: 'expired'; ageSeconds: number }
  /** Missing, malformed, altered, or signed with another secret. */
  | { status: 'invalid' };

/** Reads a token. Never throws for a bad one. */
export function checkFormToken(token: unknown, options: TokenOptions = {}): FormTokenVerdict {
  if (typeof token !== 'string' || token === '' || token.length > MAX_TOKEN_LENGTH) {
    return { status: 'invalid' };
  }
  const parts = token.split('.');
  if (parts.length !== 4) return { status: 'invalid' };
  const [version, issued, nonce, signature] = parts;
  if (version !== VERSION || !issued || !nonce || !signature) return { status: 'invalid' };
  if (!/^[0-9a-z]{1,12}$/.test(issued)) return { status: 'invalid' };

  const expected = Buffer.from(
    sign(`${version}.${issued}.${nonce}`, options.secret ?? sessionSecret()),
  );
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { status: 'invalid' };
  }

  const issuedAtMs = Number.parseInt(issued, 36);
  const nowMs = (options.now ?? new Date()).getTime();
  const ageSeconds = (nowMs - issuedAtMs) / 1000;
  if (!Number.isFinite(ageSeconds) || ageSeconds < -CLOCK_SKEW_SECONDS) {
    return { status: 'invalid' };
  }
  if (ageSeconds > TOKEN_MAX_AGE_SECONDS) return { status: 'expired', ageSeconds };
  if (ageSeconds < MIN_FILL_SECONDS) return { status: 'too_fast', ageSeconds };
  return { status: 'ok', ageSeconds };
}

export type SubmissionVerdict =
  /** Go on and handle the enquiry. */
  | 'accept'
  /** A robot: it filled the field no person sees. Answer as if all went well, and keep nothing. */
  | 'discard'
  /** Possibly a person (a stale page, or an unusually quick one). Ask them to send it again. */
  | 'ask_again';

/**
 * Decides what to do with a posted form before any of it is saved.
 *
 * A filled honeypot is dropped without telling the sender: no person can fill
 * a field they cannot see. Everything else that fails gets the form back with
 * its answers kept and a request to send it once more: a form that returned
 * impossibly fast, a token that has expired (the page was left open over
 * lunch) or one that cannot be read (the site was restarted with a new secret
 * in between). A script that does not read the answer stops there; a person
 * loses nothing.
 */
export function inspectSubmission(
  guard: { honeypot: string; formToken: string },
  options: TokenOptions = {},
): SubmissionVerdict {
  if (guard.honeypot.trim() !== '') return 'discard';
  const verdict = checkFormToken(guard.formToken, options);
  return verdict.status === 'ok' ? 'accept' : 'ask_again';
}

/**
 * The token to put into a form that is shown again after a round trip: the one
 * the visitor already has while it is still good, otherwise a new one.
 */
export function tokenForRedisplay(current: string, options: TokenOptions = {}): string {
  const verdict = checkFormToken(current, options);
  return verdict.status === 'ok' || verdict.status === 'too_fast'
    ? current
    : reissueFormToken(options);
}
