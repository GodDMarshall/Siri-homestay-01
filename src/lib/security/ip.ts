import 'server-only';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { ipHashSalt } from '@/lib/env';

// A visitor's address is used for two things only: throttling and abuse review.
// Neither needs the address itself, so it never leaves this module. What comes
// out is a keyed SHA-256 digest (the key is IP_HASH_SALT), 64 hex characters,
// which is what the `ip_hash` columns and the rate limiter store.
//
// Trust: the first entry of X-Forwarded-For is the client as reported by the
// outermost proxy. That is only reliable when the hosting platform or reverse
// proxy sets or overwrites the header; a proxy that appends to whatever the
// client sent lets a visitor choose their own "address". See
// docs/PLATFORM_API.md, "Client address".

/** Anything with a `get(name)` that returns a header value: `Headers`, `ReadonlyHeaders`. */
export interface HeaderSource {
  get(name: string): string | null;
}

function stripPortAndBrackets(value: string): string {
  const text = value.trim();
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    return end > 0 ? text.slice(1, end) : text;
  }
  // "203.0.113.7:51234": an IPv4 address with a port. A bare IPv6 address has
  // more than one colon and is left alone.
  if (text.split(':').length === 2 && text.includes('.')) {
    return text.slice(0, text.indexOf(':'));
  }
  return text;
}

function expandIpv6(address: string): number[] | null {
  const [head = '', tail, ...rest] = address.split('::');
  if (rest.length > 0) return null;
  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups: number[] = [];
    for (const group of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
      groups.push(Number.parseInt(group, 16));
    }
    return groups;
  };
  const left = parseGroups(head);
  const right = tail === undefined ? [] : parseGroups(tail);
  if (!left || !right) return null;
  if (tail === undefined) return left.length === 8 ? left : null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/**
 * One stable spelling per network position. IPv4 stays whole. IPv6 is cut to
 * its /64 prefix: a single subscriber controls a whole /64, so hashing the full
 * address would give them 2^64 separate identities for the rate limiter.
 */
function canonicalAddress(raw: string): string | null {
  let candidate = stripPortAndBrackets(raw);
  const zone = candidate.indexOf('%');
  if (zone >= 0) candidate = candidate.slice(0, zone);

  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(candidate);
  if (mapped?.[1]) candidate = mapped[1];

  const family = isIP(candidate);
  if (family === 4) return candidate;
  if (family !== 6) return null;

  // An IPv6 address written with a dotted IPv4 tail is rare outside the mapped
  // form handled above; treat the whole text as the identity rather than guess.
  if (candidate.includes('.')) return candidate.toLowerCase();
  const groups = expandIpv6(candidate);
  if (!groups) return null;
  // ::ffff:cb00:7107 is 203.0.113.7 written in hexadecimal: the same IPv4 address.
  const [g0, g1, g2, g3, g4, g5, high, low] = groups;
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff &&
    high !== undefined &&
    low !== undefined
  ) {
    return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`;
}

function firstAddress(headers: HeaderSource): string | null {
  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    const firstHop = forwardedFor.split(',')[0];
    const address = firstHop ? canonicalAddress(firstHop) : null;
    if (address) return address;
  }
  const realIp = headers.get('x-real-ip');
  return realIp ? canonicalAddress(realIp) : null;
}

function digest(address: string): string {
  return createHmac('sha256', ipHashSalt()).update(`ip:${address}`).digest('hex');
}

/**
 * The salted hash of the caller's address, or null when the request carries no
 * usable address header. The address itself is not returned, logged or kept.
 */
export function clientIpHash(headers: HeaderSource): string | null {
  const address = firstAddress(headers);
  return address ? digest(address) : null;
}

/**
 * A salted hash of any other value that identifies who is being throttled (for
 * example an account's email address), so that `rate_limit_hits` never holds
 * the value itself. `purpose` keeps keys of different kinds apart.
 */
export function throttleKey(purpose: string, value: string): string {
  return createHmac('sha256', ipHashSalt()).update(`${purpose}:${value}`).digest('hex');
}

/** Rate-limit key for requests whose address could not be read: they share one allowance. */
export const UNKNOWN_ADDRESS_KEY = 'address-unknown';
