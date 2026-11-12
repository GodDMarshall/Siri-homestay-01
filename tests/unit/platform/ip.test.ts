import { describe, expect, it } from 'vitest';
import { clientIpHash, throttleKey } from '@/lib/security/ip';

function hashOf(headers: Record<string, string>): string | null {
  return clientIpHash(new Headers(headers));
}

describe('clientIpHash', () => {
  it('returns a 64-character hex digest, never the address', () => {
    const hash = hashOf({ 'x-forwarded-for': '203.0.113.7' });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('203');
    // What the ip_hash columns accept.
    expect(hash).toMatch(/^[A-Za-z0-9+/=_-]{32,128}$/);
  });

  it('is stable for one address and different for another', () => {
    expect(hashOf({ 'x-forwarded-for': '203.0.113.7' })).toBe(
      hashOf({ 'x-forwarded-for': '203.0.113.7' }),
    );
    expect(hashOf({ 'x-forwarded-for': '203.0.113.7' })).not.toBe(
      hashOf({ 'x-forwarded-for': '203.0.113.8' }),
    );
  });

  it('takes the first hop of X-Forwarded-For', () => {
    const direct = hashOf({ 'x-forwarded-for': '203.0.113.7' });
    expect(hashOf({ 'x-forwarded-for': '203.0.113.7, 10.0.0.2, 172.16.0.9' })).toBe(direct);
    expect(hashOf({ 'x-forwarded-for': '  203.0.113.7  ,10.0.0.2' })).toBe(direct);
    expect(hashOf({ 'x-forwarded-for': '203.0.113.7:51234' })).toBe(direct);
  });

  it('falls back to X-Real-IP, and prefers X-Forwarded-For when both are present', () => {
    const direct = hashOf({ 'x-forwarded-for': '203.0.113.7' });
    expect(hashOf({ 'x-real-ip': '203.0.113.7' })).toBe(direct);
    expect(hashOf({ 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '198.51.100.1' })).toBe(direct);
    // A first hop that is not an address is ignored.
    expect(hashOf({ 'x-forwarded-for': 'unknown, 10.0.0.2', 'x-real-ip': '203.0.113.7' })).toBe(
      direct,
    );
  });

  it('returns null when there is no usable address', () => {
    expect(hashOf({})).toBeNull();
    expect(hashOf({ 'x-forwarded-for': '' })).toBeNull();
    expect(hashOf({ 'x-forwarded-for': 'not-an-address' })).toBeNull();
    expect(hashOf({ 'x-real-ip': '999.1.1.1' })).toBeNull();
    expect(hashOf({ 'x-forwarded-for': '<script>alert(1)</script>' })).toBeNull();
  });

  it('treats an IPv4-mapped address written in hexadecimal as the IPv4 address too', () => {
    const plain = hashOf({ 'x-forwarded-for': '203.0.113.7' });
    expect(hashOf({ 'x-forwarded-for': '::ffff:cb00:7107' })).toBe(plain);
    expect(hashOf({ 'x-forwarded-for': '0:0:0:0:0:ffff:cb00:7107' })).toBe(plain);
    expect(hashOf({ 'x-forwarded-for': '::ffff:cb00:7108' })).not.toBe(plain);
  });

  it('treats an IPv4-mapped IPv6 address as the IPv4 address', () => {
    expect(hashOf({ 'x-forwarded-for': '::ffff:203.0.113.7' })).toBe(
      hashOf({ 'x-forwarded-for': '203.0.113.7' }),
    );
  });

  it('gives every address in one IPv6 /64 the same hash', () => {
    const first = hashOf({ 'x-forwarded-for': '2001:db8:1234:5678::1' });
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOf({ 'x-forwarded-for': '2001:db8:1234:5678:aaaa:bbbb:cccc:dddd' })).toBe(first);
    expect(hashOf({ 'x-forwarded-for': '2001:0DB8:1234:5678:0:0:0:9' })).toBe(first);
    expect(hashOf({ 'x-forwarded-for': '[2001:db8:1234:5678::1]:443' })).toBe(first);
    expect(hashOf({ 'x-forwarded-for': '2001:db8:1234:5679::1' })).not.toBe(first);
    expect(hashOf({ 'x-forwarded-for': '::1' })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('throttleKey', () => {
  it('hashes a value under a purpose', () => {
    const key = throttleKey('login-account', 'owner@example.com');
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain('owner');
    expect(throttleKey('login-account', 'owner@example.com')).toBe(key);
    expect(throttleKey('login-account', 'other@example.com')).not.toBe(key);
    expect(throttleKey('something-else', 'owner@example.com')).not.toBe(key);
  });
});
