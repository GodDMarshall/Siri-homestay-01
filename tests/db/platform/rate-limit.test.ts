import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import {
  cleanupRateLimits,
  consume,
  peek,
  refund,
  resetRateLimit,
  type RateLimitRule,
} from '@/lib/security/rate-limit';
import { closeDb, fakeIpHash, resetData } from './helpers';

const RULE: RateLimitRule = { limit: 3, windowSeconds: 60 };
// The start of a one-minute window, so the arithmetic in the tests is exact.
const WINDOW_START = new Date('2027-03-01T10:00:00.000Z');
const at = (seconds: number) => new Date(WINDOW_START.getTime() + seconds * 1000);

beforeEach(resetData);
afterAll(async () => {
  await resetData();
  await closeDb();
});

async function storedCount(bucket: string, keyHash: string): Promise<number[]> {
  const rows = await db()<{ count: number }[]>`
    select count from app.rate_limit_hits
     where bucket = ${bucket} and key_hash = ${keyHash}
     order by window_start
  `;
  return rows.map((row) => row.count);
}

describe('consume', () => {
  it('allows up to the limit and reports what is left', async () => {
    const key = fakeIpHash(1);
    const first = await consume('enquiry', key, RULE, at(5));
    expect(first).toEqual({
      allowed: true,
      limit: 3,
      count: 1,
      remaining: 2,
      retryAfterSeconds: 0,
      resetAt: at(60),
    });
    expect(await consume('enquiry', key, RULE, at(6))).toMatchObject({
      allowed: true,
      count: 2,
      remaining: 1,
    });
    expect(await consume('enquiry', key, RULE, at(7))).toMatchObject({
      allowed: true,
      count: 3,
      remaining: 0,
    });
  });

  it('blocks after the limit and says how long to wait', async () => {
    const key = fakeIpHash(2);
    for (let hit = 0; hit < 3; hit += 1) await consume('enquiry', key, RULE, at(10));
    const blocked = await consume('enquiry', key, RULE, at(45));
    expect(blocked).toEqual({
      allowed: false,
      limit: 3,
      count: 4,
      remaining: 0,
      retryAfterSeconds: 15,
      resetAt: at(60),
    });
    // Still blocked, and the wait only gets shorter.
    expect(await consume('enquiry', key, RULE, at(59.5))).toMatchObject({
      allowed: false,
      count: 5,
      retryAfterSeconds: 1,
    });
  });

  it('starts again in a new window', async () => {
    const key = fakeIpHash(3);
    for (let hit = 0; hit < 5; hit += 1) await consume('enquiry', key, RULE, at(30));
    expect(await consume('enquiry', key, RULE, at(59.999))).toMatchObject({ allowed: false });

    const next = await consume('enquiry', key, RULE, at(60));
    expect(next).toMatchObject({ allowed: true, count: 1, remaining: 2, resetAt: at(120) });
    // The old window is kept as its own row until it is cleaned up.
    expect(await storedCount('enquiry', key)).toEqual([6, 1]);
  });

  it('keeps buckets and keys apart', async () => {
    const one = fakeIpHash(4);
    const two = fakeIpHash(5);
    for (let hit = 0; hit < 4; hit += 1) await consume('enquiry', one, RULE, at(1));
    expect(await consume('enquiry', one, RULE, at(2))).toMatchObject({ allowed: false });
    expect(await consume('enquiry', two, RULE, at(2))).toMatchObject({ allowed: true, count: 1 });
    expect(await consume('login:address', one, RULE, at(2))).toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it('never lets more than the limit through when hits arrive at the same instant', async () => {
    const key = fakeIpHash(6);
    const rule: RateLimitRule = { limit: 5, windowSeconds: 60 };
    const results = await Promise.all(
      Array.from({ length: 40 }, () => consume('enquiry', key, rule, at(20))),
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(5);
    expect(results.filter((result) => !result.allowed)).toHaveLength(35);
    // Every hit got a count of its own: none was lost or counted twice.
    expect(results.map((result) => result.count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 40 }, (_, index) => index + 1),
    );
    expect(await storedCount('enquiry', key)).toEqual([40]);
  });

  it('holds across separate connections too', async () => {
    const key = fakeIpHash(7);
    const rule: RateLimitRule = { limit: 2, windowSeconds: 60 };
    // Several rounds of simultaneous hits; the pool spreads them over its connections.
    let allowed = 0;
    for (let round = 0; round < 5; round += 1) {
      const results = await Promise.all(
        Array.from({ length: 8 }, () => consume('enquiry', key, rule, at(round))),
      );
      allowed += results.filter((result) => result.allowed).length;
    }
    expect(allowed).toBe(2);
  });

  it('refuses a rule or a key that makes no sense', async () => {
    const key = fakeIpHash(8);
    await expect(consume('', key, RULE)).rejects.toThrow(/blank/);
    await expect(consume('enquiry', '  ', RULE)).rejects.toThrow(/blank/);
    await expect(consume('enquiry', key, { limit: 0, windowSeconds: 60 })).rejects.toThrow(/limit/);
    await expect(consume('enquiry', key, { limit: 1.5, windowSeconds: 60 })).rejects.toThrow(
      /limit/,
    );
    await expect(consume('enquiry', key, { limit: 1, windowSeconds: 0 })).rejects.toThrow(
      /windowSeconds/,
    );
    await expect(consume('enquiry', key, { limit: 1, windowSeconds: 90_000 })).rejects.toThrow(
      /windowSeconds/,
    );
    expect(await storedCount('enquiry', key)).toEqual([]);
  });
});

describe('peek, refund and reset', () => {
  it('peek reads without counting', async () => {
    const key = fakeIpHash(9);
    expect(await peek('enquiry', key, RULE, at(1))).toMatchObject({
      allowed: true,
      count: 0,
      remaining: 3,
    });
    await consume('enquiry', key, RULE, at(1));
    await consume('enquiry', key, RULE, at(1));
    expect(await peek('enquiry', key, RULE, at(2))).toMatchObject({
      allowed: true,
      count: 2,
      remaining: 1,
    });
    await consume('enquiry', key, RULE, at(2));
    // Three used: one more would be over the limit.
    expect(await peek('enquiry', key, RULE, at(3))).toMatchObject({
      allowed: false,
      count: 3,
      remaining: 0,
      retryAfterSeconds: 57,
    });
    expect(await storedCount('enquiry', key)).toEqual([3]);
  });

  it('refund gives one hit back and never goes below zero', async () => {
    const key = fakeIpHash(10);
    await consume('login:address', key, RULE, at(1));
    await consume('login:address', key, RULE, at(1));
    await refund('login:address', key, RULE, at(2));
    expect(await storedCount('login:address', key)).toEqual([1]);
    await refund('login:address', key, RULE, at(2));
    await refund('login:address', key, RULE, at(2));
    expect(await storedCount('login:address', key)).toEqual([0]);
    // Nothing to give back for a key that was never counted.
    await refund('login:address', fakeIpHash(11), RULE, at(2));
    expect(await storedCount('login:address', fakeIpHash(11))).toEqual([]);
  });

  it('reset forgets one key in one bucket', async () => {
    const key = fakeIpHash(12);
    for (let hit = 0; hit < 4; hit += 1) await consume('login:account', key, RULE, at(1));
    await consume('login:account', key, RULE, at(61));
    await consume('enquiry', key, RULE, at(1));
    await consume('login:account', fakeIpHash(13), RULE, at(1));

    await resetRateLimit('login:account', key);

    expect(await storedCount('login:account', key)).toEqual([]);
    expect(await storedCount('enquiry', key)).toEqual([1]);
    expect(await storedCount('login:account', fakeIpHash(13))).toEqual([1]);
    expect(await consume('login:account', key, RULE, at(2))).toMatchObject({
      allowed: true,
      count: 1,
    });
  });
});

describe('cleanupRateLimits', () => {
  it('deletes old windows and keeps recent ones', async () => {
    const key = fakeIpHash(14);
    const rule: RateLimitRule = { limit: 3, windowSeconds: 3600 };
    const now = new Date('2027-03-10T12:30:00.000Z');
    const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
    // Written directly, so that the clean-up consume() runs now and then cannot interfere.
    const rows = [72, 49, 47, 1, 0].map((hours) => ({
      bucket: 'enquiry',
      key_hash: key,
      window_start: new Date(Math.floor(hoursAgo(hours).getTime() / 3_600_000) * 3_600_000),
      count: 1,
    }));
    await db()`insert into app.rate_limit_hits ${db()(rows)}`;

    expect(await cleanupRateLimits(undefined, now)).toBe(2);
    expect(await storedCount('enquiry', key)).toEqual([1, 1, 1]);
    // A tighter cut-off takes more.
    expect(await cleanupRateLimits(2 * 3600, now)).toBe(1);
    // The current window is untouched and still counts.
    expect(await consume('enquiry', key, rule, now)).toMatchObject({ count: 2 });
  });

  it('runs from consume now and then, so the table does not grow for ever', async () => {
    const stale = new Date('2020-01-01T00:00:00.000Z');
    await db()`
      insert into app.rate_limit_hits (bucket, key_hash, window_start, count)
      values ('enquiry', ${fakeIpHash(15)}, ${stale}, 1)
    `;
    // One call in fifty cleans up: after 600 calls the chance it never ran is about 1 in 180,000.
    const now = new Date();
    for (let batch = 0; batch < 30; batch += 1) {
      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          consume('noise', fakeIpHash(100 + batch * 20 + index), RULE, now),
        ),
      );
    }
    expect(await storedCount('enquiry', fakeIpHash(15))).toEqual([]);
  });
});
