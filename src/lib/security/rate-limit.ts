import 'server-only';
import { db } from '@/lib/db';

// Fixed-window rate limiter on app.rate_limit_hits.
//
// Time is cut into windows of `windowSeconds`, aligned to the Unix epoch. Each
// (bucket, key, window) is one row holding a count. Counting a hit is a single
// INSERT ... ON CONFLICT DO UPDATE, which PostgreSQL runs atomically: however
// many requests arrive at once, each gets a different count and at most `limit`
// of them are allowed.
//
// Use one rule per bucket name. Two rules with different window lengths on the
// same bucket would write windows that do not line up.

export interface RateLimitRule {
  /** Hits allowed per window. */
  limit: number;
  /** Length of the window in seconds. */
  windowSeconds: number;
}

export interface RateLimitResult {
  /** False once the window has had more than `limit` hits. */
  allowed: boolean;
  limit: number;
  /** Hits counted in the current window, this one included for `consume`. */
  count: number;
  /** Hits left in the current window. */
  remaining: number;
  /** Seconds until the window ends: 0 when allowed. */
  retryAfterSeconds: number;
  /** When the current window ends and the count starts again. */
  resetAt: Date;
}

/** The longest window a rule may use. */
export const MAX_WINDOW_SECONDS = 24 * 60 * 60;
/** Windows that started longer ago than this are deleted by the clean-up: never a window still in use. */
const RETENTION_SECONDS = 2 * MAX_WINDOW_SECONDS;
/** One call in this many also clears out old windows, so the table stays small without a scheduler. */
const CLEANUP_ONE_IN = 50;

function assertRule(bucket: string, keyHash: string, rule: RateLimitRule): void {
  if (bucket.trim() === '' || keyHash.trim() === '') {
    throw new Error('Rate limit: bucket and key must not be blank.');
  }
  if (!Number.isInteger(rule.limit) || rule.limit < 1) {
    throw new Error('Rate limit: limit must be a whole number of at least 1.');
  }
  if (
    !Number.isInteger(rule.windowSeconds) ||
    rule.windowSeconds < 1 ||
    rule.windowSeconds > MAX_WINDOW_SECONDS
  ) {
    throw new Error(
      `Rate limit: windowSeconds must be a whole number from 1 to ${MAX_WINDOW_SECONDS}.`,
    );
  }
}

function windowOf(rule: RateLimitRule, now: Date): { start: Date; end: Date } {
  const lengthMs = rule.windowSeconds * 1000;
  const startMs = Math.floor(now.getTime() / lengthMs) * lengthMs;
  return { start: new Date(startMs), end: new Date(startMs + lengthMs) };
}

function describe(rule: RateLimitRule, count: number, end: Date, now: Date, allowed: boolean) {
  return {
    allowed,
    limit: rule.limit,
    count,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((end.getTime() - now.getTime()) / 1000)),
    resetAt: end,
  } satisfies RateLimitResult;
}

/**
 * Counts one hit and says whether it is within the limit. The first `limit`
 * calls in a window are allowed; later ones are not, and report how long to wait.
 *
 * `keyHash` must be a hash (see `clientIpHash` and `throttleKey` in ./ip), never
 * an address or an email.
 */
export async function consume(
  bucket: string,
  keyHash: string,
  rule: RateLimitRule,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  assertRule(bucket, keyHash, rule);
  const { start, end } = windowOf(rule, now);
  const sql = db();
  const rows = await sql<{ count: number }[]>`
    insert into app.rate_limit_hits (bucket, key_hash, window_start, count)
    values (${bucket}, ${keyHash}, ${start}, 1)
    on conflict (bucket, key_hash, window_start)
    do update set count = app.rate_limit_hits.count + 1
    returning count
  `;
  const count = rows[0]?.count;
  if (count === undefined) {
    throw new Error('Rate limit: the hit could not be counted.');
  }
  if (Math.floor(Math.random() * CLEANUP_ONE_IN) === 0) {
    await cleanupRateLimits(RETENTION_SECONDS, now);
  }
  return describe(rule, count, end, now, count <= rule.limit);
}

/**
 * Reads the current window without counting a hit. `allowed` here means one
 * more hit would still be within the limit.
 */
export async function peek(
  bucket: string,
  keyHash: string,
  rule: RateLimitRule,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  assertRule(bucket, keyHash, rule);
  const { start, end } = windowOf(rule, now);
  const sql = db();
  const rows = await sql<{ count: number }[]>`
    select count
      from app.rate_limit_hits
     where bucket = ${bucket} and key_hash = ${keyHash} and window_start = ${start}
  `;
  const count = rows[0]?.count ?? 0;
  return describe(rule, count, end, now, count < rule.limit);
}

/**
 * Gives back one hit in the current window, for limits that should only count
 * failures: `consume` first, so that simultaneous attempts cannot all pass, then
 * `refund` when the attempt turns out to be a success.
 */
export async function refund(
  bucket: string,
  keyHash: string,
  rule: RateLimitRule,
  now: Date = new Date(),
): Promise<void> {
  assertRule(bucket, keyHash, rule);
  const { start } = windowOf(rule, now);
  const sql = db();
  await sql`
    update app.rate_limit_hits
       set count = count - 1
     where bucket = ${bucket} and key_hash = ${keyHash} and window_start = ${start}
       and count > 0
  `;
}

/** Forgets every window of one key in one bucket (for example after a successful sign-in). */
export async function resetRateLimit(bucket: string, keyHash: string): Promise<void> {
  const sql = db();
  await sql`
    delete from app.rate_limit_hits where bucket = ${bucket} and key_hash = ${keyHash}
  `;
}

/**
 * Deletes windows that started more than `olderThanSeconds` ago and returns how
 * many rows went. `consume` runs it now and then; it is safe to call at any time.
 */
export async function cleanupRateLimits(
  olderThanSeconds: number = RETENTION_SECONDS,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - olderThanSeconds * 1000);
  const sql = db();
  const result = await sql`
    delete from app.rate_limit_hits where window_start < ${cutoff}
  `;
  return result.count;
}
