import { describe, expect, it } from 'vitest';
import { isOwner, loginPath, ownerOnlyProblem, safeNextPath } from '@/lib/auth/access';

describe('safeNextPath (where sign-in may send someone)', () => {
  it.each([
    ['/admin', '/admin'],
    ['/admin/enquiries', '/admin/enquiries'],
    [
      '/admin/reservations/7d3b0c1e-1111-4222-8333-444455556666',
      '/admin/reservations/7d3b0c1e-1111-4222-8333-444455556666',
    ],
    ['/admin/calendar?from=2027-03-01&units=2', '/admin/calendar?from=2027-03-01&units=2'],
    ['/admin/enquiries?status=new#top', '/admin/enquiries?status=new'],
  ])('keeps %s', (value, expected) => {
    expect(safeNextPath(value)).toBe(expected);
  });

  it.each([
    ['another site', 'https://evil.example/admin'],
    ['another site without a scheme', '//evil.example/admin'],
    ['a scheme-relative path with a backslash', '/\\evil.example/admin'],
    ['a backslash further in', '/admin\\..\\..\\evil'],
    ['a javascript address', 'javascript:alert(1)'],
    ['a data address', 'data:text/html,hello'],
    ['a public page', '/enquire'],
    ['the home page', '/'],
    ['a path that only starts like the dashboard', '/administrator'],
    ['a path that only starts like the dashboard, with a dash', '/admin-tools'],
    ['a climb out of the dashboard', '/admin/../enquire'],
    ['an encoded climb out of the dashboard', '/admin/%2e%2e/enquire'],
    ['a doubled slash inside', '/admin//evil.example'],
    ['a relative path', 'admin/enquiries'],
    ['the sign-in page itself', '/admin/login'],
    ['the sign-in page with its own next', '/admin/login?next=/admin/login'],
    ['a line break', '/admin\n/evil'],
    ['a tab', '/admin\t/evil'],
    ['an empty string', ''],
    ['a very long value', `/admin/${'a'.repeat(600)}`],
    ['a number', 42],
    ['an array', ['/admin']],
    ['undefined', undefined],
    ['null', null],
  ])('falls back to the dashboard home for %s', (_label, value) => {
    expect(safeNextPath(value)).toBe('/admin');
  });

  it('never returns anything that is not a path under /admin', () => {
    const hostile = [
      '/admin@evil.example',
      '/admin:8080',
      '/admin/..%2f..%2fenquire',
      '/admin/%5c%5cevil.example',
      '/admin?next=//evil.example',
      'http://dashboard.invalid/admin',
      '/admin/\u202eevil',
    ];
    for (const value of hostile) {
      const result = safeNextPath(value);
      expect(
        result === '/admin' || result.startsWith('/admin/') || result.startsWith('/admin?'),
      ).toBe(true);
      expect(result.startsWith('//')).toBe(false);
      expect(result).not.toContain('\\');
    }
  });
});

describe('loginPath', () => {
  it('is the sign-in page, with a return address when one is acceptable', () => {
    expect(loginPath()).toBe('/admin/login');
    expect(loginPath(null)).toBe('/admin/login');
    expect(loginPath('/admin')).toBe('/admin/login');
    expect(loginPath('/admin/enquiries?status=new')).toBe(
      '/admin/login?next=%2Fadmin%2Fenquiries%3Fstatus%3Dnew',
    );
    expect(loginPath('https://evil.example')).toBe('/admin/login');
  });

  it('round-trips through the validator', () => {
    const next = new URL(
      loginPath('/admin/calendar?from=2027-03-01'),
      'http://x.invalid',
    ).searchParams.get('next');
    expect(safeNextPath(next)).toBe('/admin/calendar?from=2027-03-01');
  });
});

describe('owner-only actions', () => {
  it('lets the owner through and tells a manager why not', () => {
    expect(isOwner({ role: 'owner' })).toBe(true);
    expect(isOwner({ role: 'manager' })).toBe(false);
    expect(ownerOnlyProblem({ role: 'owner' })).toBeNull();
    expect(ownerOnlyProblem({ role: 'manager' })).toMatch(/Only the owner/);
  });
});
