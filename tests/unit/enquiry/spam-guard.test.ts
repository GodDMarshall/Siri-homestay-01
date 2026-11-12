import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  MIN_FILL_SECONDS,
  TOKEN_MAX_AGE_SECONDS,
  checkFormToken,
  inspectSubmission,
  issueFormToken,
  reissueFormToken,
  tokenForRedisplay,
} from '@/lib/enquiry/spam-guard';

const SECRET = 'unit-test-secret-that-is-long-enough-0123456789';
const NOW = new Date('2027-03-01T10:00:00.000Z');

function later(seconds: number): Date {
  return new Date(NOW.getTime() + seconds * 1000);
}

function issued(): string {
  return issueFormToken({ secret: SECRET, now: NOW });
}

describe('form token', () => {
  it('has four parts and holds nothing but a time and a random value', () => {
    const token = issued();
    const parts = token.split('.');
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('v1');
    expect(Number.parseInt(parts[1] ?? '', 36)).toBe(NOW.getTime());
    expect(token.length).toBeLessThan(120);
  });

  it('differs every time, even within one millisecond', () => {
    expect(issued()).not.toBe(issued());
  });

  it('is accepted once a person has had time to fill the form', () => {
    expect(checkFormToken(issued(), { secret: SECRET, now: later(MIN_FILL_SECONDS) })).toEqual({
      status: 'ok',
      ageSeconds: MIN_FILL_SECONDS,
    });
    expect(checkFormToken(issued(), { secret: SECRET, now: later(600) }).status).toBe('ok');
  });

  it('is too fast before the minimum fill time', () => {
    expect(checkFormToken(issued(), { secret: SECRET, now: NOW }).status).toBe('too_fast');
    expect(
      checkFormToken(issued(), { secret: SECRET, now: later(MIN_FILL_SECONDS - 0.5) }).status,
    ).toBe('too_fast');
  });

  it('expires', () => {
    expect(
      checkFormToken(issued(), { secret: SECRET, now: later(TOKEN_MAX_AGE_SECONDS) }).status,
    ).toBe('ok');
    expect(
      checkFormToken(issued(), { secret: SECRET, now: later(TOKEN_MAX_AGE_SECONDS + 1) }).status,
    ).toBe('expired');
    expect(TOKEN_MAX_AGE_SECONDS).toBe(4 * 60 * 60);
  });

  it('is refused when any part of it was altered', () => {
    const token = issued();
    const [version, time, nonce, signature] = token.split('.') as [string, string, string, string];
    const options = { secret: SECRET, now: later(60) };
    // Back-dated by an hour to get past the timing check: the signature no longer fits.
    const earlier = (NOW.getTime() - 3_600_000).toString(36);
    expect(checkFormToken([version, earlier, nonce, signature].join('.'), options).status).toBe(
      'invalid',
    );
    expect(checkFormToken([version, time, `${nonce}x`, signature].join('.'), options).status).toBe(
      'invalid',
    );
    expect(
      checkFormToken([version, time, nonce, `${signature.slice(0, -1)}A`].join('.'), options)
        .status,
    ).toBe('invalid');
    expect(checkFormToken(['v2', time, nonce, signature].join('.'), options).status).toBe(
      'invalid',
    );
    expect(checkFormToken(token, options).status).toBe('ok');
  });

  it('is refused when signed with another secret', () => {
    const forged = issueFormToken({
      secret: 'another-secret-entirely-0123456789-abcdef',
      now: NOW,
    });
    expect(checkFormToken(forged, { secret: SECRET, now: later(60) }).status).toBe('invalid');
  });

  it('cannot be forged with the session secret used directly as the key', () => {
    const payload = `v1.${NOW.getTime().toString(36)}.AAAAAAAAAAAA`;
    const signature = createHmac('sha256', SECRET).update(payload).digest('base64url');
    expect(
      checkFormToken(`${payload}.${signature}`, { secret: SECRET, now: later(60) }).status,
    ).toBe('invalid');
  });

  it('is refused when it claims to come from the future', () => {
    const fromTomorrow = issueFormToken({ secret: SECRET, now: later(24 * 60 * 60) });
    expect(checkFormToken(fromTomorrow, { secret: SECRET, now: NOW }).status).toBe('invalid');
  });

  it('tolerates a server whose clock is a little behind', () => {
    const aheadByHalfAMinute = issueFormToken({ secret: SECRET, now: later(30) });
    expect(checkFormToken(aheadByHalfAMinute, { secret: SECRET, now: NOW }).status).toBe(
      'too_fast',
    );
  });

  it.each([
    ['nothing', ''],
    ['not a token', 'hello'],
    ['too few parts', 'v1.abc.def'],
    ['too many parts', 'v1.a.b.c.d'],
    ['a time that is not a number', 'v1.!!!.abc.def'],
    ['a very long value', `v1.${'a'.repeat(400)}.b.c`],
    ['empty parts', 'v1...'],
  ])('never throws for %s', (_what, value) => {
    expect(checkFormToken(value, { secret: SECRET, now: NOW })).toEqual({ status: 'invalid' });
  });

  it.each([undefined, null, 42, {}, ['v1', 'a', 'b', 'c']])(
    'never throws for a value that is not text (%j)',
    (value) => {
      expect(checkFormToken(value, { secret: SECRET, now: NOW })).toEqual({ status: 'invalid' });
    },
  );
});

describe('what happens to a posted form', () => {
  const options = { secret: SECRET, now: later(30) };

  it('accepts a form from a person', () => {
    expect(inspectSubmission({ honeypot: '', formToken: issued() }, options)).toBe('accept');
    expect(inspectSubmission({ honeypot: '   ', formToken: issued() }, options)).toBe('accept');
  });

  it('discards a form whose hidden field was filled in, whatever the token says', () => {
    expect(
      inspectSubmission({ honeypot: 'https://example.com', formToken: issued() }, options),
    ).toBe('discard');
    expect(inspectSubmission({ honeypot: 'x', formToken: '' }, options)).toBe('discard');
  });

  it('hands back a form that returned faster than a person can type, rather than dropping it', () => {
    expect(
      inspectSubmission({ honeypot: '', formToken: issued() }, { secret: SECRET, now: later(1) }),
    ).toBe('ask_again');
  });

  it('asks a visitor whose page went stale to send the form again', () => {
    expect(
      inspectSubmission(
        { honeypot: '', formToken: issued() },
        { secret: SECRET, now: later(TOKEN_MAX_AGE_SECONDS + 60) },
      ),
    ).toBe('ask_again');
  });

  it('asks again, and does not accuse, when the token is missing or was altered', () => {
    expect(inspectSubmission({ honeypot: '', formToken: '' }, options)).toBe('ask_again');
    expect(inspectSubmission({ honeypot: '', formToken: `${issued()}x` }, options)).toBe(
      'ask_again',
    );
  });
});

describe('the token of a form that is shown again', () => {
  it('stays the same while it is still good', () => {
    const token = issued();
    expect(tokenForRedisplay(token, { secret: SECRET, now: later(1) })).toBe(token);
    expect(tokenForRedisplay(token, { secret: SECRET, now: later(900) })).toBe(token);
  });

  it('is replaced when it has expired or cannot be read', () => {
    const afterExpiry = { secret: SECRET, now: later(TOKEN_MAX_AGE_SECONDS + 60) };
    const fresh = tokenForRedisplay(issued(), afterExpiry);
    expect(fresh).not.toBe('');
    expect(checkFormToken(fresh, afterExpiry).status).toBe('ok');
    expect(checkFormToken(tokenForRedisplay('garbage', afterExpiry), afterExpiry).status).toBe(
      'ok',
    );
  });

  it('lets the visitor send again at once: they have already been at the form for a while', () => {
    const fresh = reissueFormToken({ secret: SECRET, now: NOW });
    expect(
      inspectSubmission({ honeypot: '', formToken: fresh }, { secret: SECRET, now: NOW }),
    ).toBe('accept');
  });

  it('still expires', () => {
    const fresh = reissueFormToken({ secret: SECRET, now: NOW });
    expect(
      checkFormToken(fresh, { secret: SECRET, now: later(TOKEN_MAX_AGE_SECONDS + 1) }).status,
    ).toBe('expired');
  });
});
