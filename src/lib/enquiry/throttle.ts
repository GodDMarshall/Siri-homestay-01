import 'server-only';
import { UNKNOWN_ADDRESS_KEY } from '@/lib/security/ip';
import { consume, refund, type RateLimitRule } from '@/lib/security/rate-limit';

// How often the enquiry form and the availability hint may be used.
//
// Each has two buckets (docs/PLATFORM_API.md, section 2.4): one per address hash,
// which is what an ordinary visitor ever meets, and one for the whole site, the
// backstop for a flood that arrives from many addresses at once. Windows are
// fixed and aligned to the clock, one rule per bucket.
//
// The enquiry numbers are meant to be humane. A family comparing dates sends two
// or three enquiries; six in an hour from one connection is already unusual, and
// the visitor who reaches the limit is told when to try again and given the
// phone numbers. Sixty an hour for the whole site is far more than five villas
// receive, and stops the database and the owner's inbox from being filled.

export const ENQUIRY_ADDRESS_BUCKET = 'enquiry:address';
export const ENQUIRY_SITE_BUCKET = 'enquiry:all';
export const ENQUIRY_ADDRESS_RULE: RateLimitRule = { limit: 6, windowSeconds: 60 * 60 };
export const ENQUIRY_SITE_RULE: RateLimitRule = { limit: 60, windowSeconds: 60 * 60 };

// The hint is asked for each time a visitor settles on a pair of dates, so its
// allowance is wider and its window shorter.
export const HINT_ADDRESS_BUCKET = 'enquiry-hint:address';
export const HINT_SITE_BUCKET = 'enquiry-hint:all';
export const HINT_ADDRESS_RULE: RateLimitRule = { limit: 30, windowSeconds: 10 * 60 };
export const HINT_SITE_RULE: RateLimitRule = { limit: 600, windowSeconds: 10 * 60 };

const SITE_KEY = 'all';

/** Which limit was reached: this visitor's own, or the whole site's. */
export type ThrottleScope = 'address' | 'site';

export type EnquirySlot =
  | {
      allowed: true;
      /**
       * Gives the slot back. Called when the enquiry was not saved after all (a date
       * the settings do not allow, say), so that correcting a form costs nothing.
       */
      release: () => Promise<void>;
    }
  | { allowed: false; scope: ThrottleScope; retryAfterSeconds: number };

function keyFor(ipHash: string | null): string {
  // Requests whose address could not be read share one allowance.
  return ipHash ?? UNKNOWN_ADDRESS_KEY;
}

/**
 * Counts one enquiry against both limits. Call it only for a form that is about
 * to be saved: forms that fail validation, and forms from robots, are not counted.
 */
export async function takeEnquirySlot(
  ipHash: string | null,
  now: Date = new Date(),
): Promise<EnquirySlot> {
  const key = keyFor(ipHash);
  const mine = await consume(ENQUIRY_ADDRESS_BUCKET, key, ENQUIRY_ADDRESS_RULE, now);
  if (!mine.allowed) {
    return { allowed: false, scope: 'address', retryAfterSeconds: mine.retryAfterSeconds };
  }
  const everyone = await consume(ENQUIRY_SITE_BUCKET, SITE_KEY, ENQUIRY_SITE_RULE, now);
  if (!everyone.allowed) {
    // This visitor did nothing wrong: the refusal must not use up their own allowance.
    await refund(ENQUIRY_ADDRESS_BUCKET, key, ENQUIRY_ADDRESS_RULE, now);
    return { allowed: false, scope: 'site', retryAfterSeconds: everyone.retryAfterSeconds };
  }
  return {
    allowed: true,
    release: async () => {
      await refund(ENQUIRY_ADDRESS_BUCKET, key, ENQUIRY_ADDRESS_RULE, now);
      await refund(ENQUIRY_SITE_BUCKET, SITE_KEY, ENQUIRY_SITE_RULE, now);
    },
  };
}

export type HintSlot =
  { allowed: true } | { allowed: false; scope: ThrottleScope; retryAfterSeconds: number };

/** Counts one availability question against both of its limits. */
export async function takeHintSlot(
  ipHash: string | null,
  now: Date = new Date(),
): Promise<HintSlot> {
  const mine = await consume(HINT_ADDRESS_BUCKET, keyFor(ipHash), HINT_ADDRESS_RULE, now);
  if (!mine.allowed) {
    return { allowed: false, scope: 'address', retryAfterSeconds: mine.retryAfterSeconds };
  }
  const everyone = await consume(HINT_SITE_BUCKET, SITE_KEY, HINT_SITE_RULE, now);
  if (!everyone.allowed) {
    return { allowed: false, scope: 'site', retryAfterSeconds: everyone.retryAfterSeconds };
  }
  return { allowed: true };
}
