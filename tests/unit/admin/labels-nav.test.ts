import { describe, expect, it } from 'vitest';
import {
  BOOKING_STATUS_LABELS,
  CHANNEL_LINK_LABELS,
  ENQUIRY_STATUS_LABELS,
  HISTORY_GROUPS,
  HOLD_KIND_LABELS,
  NOTICE_KIND_LABELS,
  NOTICE_STATUS_LABELS,
  PAYMENT_RECORD_NOTE,
  PAYMENT_STATUS_LABELS,
  RATE_BASIS_LABELS,
  RATE_STATUS_LABELS,
  VILLA_STATUS_LABELS,
  actionLabel,
  recordKindLabel,
  statusLabelOf,
  type StatusLabel,
} from '@/lib/admin/labels';
import {
  ADMIN_NAV,
  QUICK_NAV_KEYS,
  allNavItems,
  currentState,
  navFor,
  quickNavFor,
  sectionLabel,
} from '@/lib/admin/nav';
import {
  ALLOCATION_KINDS,
  ENQUIRY_STATUSES,
  PAYMENT_STATUSES,
  RATE_BASES,
  RESERVATION_STATUSES,
  UNIT_STATUSES,
} from '@/lib/booking/types';

const TONES = ['neutral', 'accent', 'info', 'success', 'warning', 'error'];

function expectComplete(table: Readonly<Record<string, StatusLabel>>, codes: readonly string[]) {
  expect(Object.keys(table).sort()).toEqual([...codes].sort());
  for (const code of codes) {
    const entry = table[code];
    expect(entry, code).toBeDefined();
    expect(entry?.label.trim().length, code).toBeGreaterThan(0);
    expect(entry?.meaning.trim().length, code).toBeGreaterThan(0);
    expect(TONES, code).toContain(entry?.tone);
    // Words for people: never a stored code.
    expect(entry?.label, code).not.toMatch(/_/);
    expect(entry?.label[0], code).toBe(entry?.label[0]?.toUpperCase());
  }
  // Two statuses of one kind must never read the same.
  const labels = codes.map((code) => table[code]?.label);
  expect(new Set(labels).size).toBe(labels.length);
}

describe('status wording', () => {
  it('has fixed words for every status the database knows', () => {
    expectComplete(ENQUIRY_STATUS_LABELS, ENQUIRY_STATUSES);
    expectComplete(BOOKING_STATUS_LABELS, RESERVATION_STATUSES);
    expectComplete(PAYMENT_STATUS_LABELS, PAYMENT_STATUSES);
    expectComplete(VILLA_STATUS_LABELS, UNIT_STATUSES);
    expectComplete(NOTICE_STATUS_LABELS, ['pending', 'sent', 'failed', 'skipped_not_configured']);
    expectComplete(RATE_STATUS_LABELS, ['draft', 'current']);
    expect(Object.keys(HOLD_KIND_LABELS).sort()).toEqual([...ALLOCATION_KINDS].sort());
    expect(Object.keys(RATE_BASIS_LABELS).sort()).toEqual([...RATE_BASES].sort());
    expect(Object.keys(NOTICE_KIND_LABELS)).toHaveLength(4);
  });

  it('uses the dashboard words, not the database ones', () => {
    expect(ENQUIRY_STATUS_LABELS.converted.label).toBe('Booked');
    expect(BOOKING_STATUS_LABELS.no_show.label).toBe('No-show');
    expect(BOOKING_STATUS_LABELS.checked_in.label).toBe('Checked in');
    expect(VILLA_STATUS_LABELS.active.label).toBe('In service');
    expect(HOLD_KIND_LABELS.reservation).toBe('Booking');
  });

  it('can never say that a channel is connected', () => {
    expect(Object.keys(CHANNEL_LINK_LABELS).sort()).toEqual(['not_applicable', 'not_connected']);
    expect(CHANNEL_LINK_LABELS.not_connected.label).toBe('Not connected');
    for (const entry of Object.values(CHANNEL_LINK_LABELS)) {
      expect(entry.label).not.toMatch(/^connected|\bsync|\bimport/i);
      expect(entry.tone).toBe('neutral');
    }
  });

  it('says that payment is a note, not a collection', () => {
    expect(PAYMENT_RECORD_NOTE).toMatch(/does not take or check payments/);
    expect(PAYMENT_STATUS_LABELS.paid.meaning).toMatch(/^Recorded as/);
  });

  it('spells out an unknown code in words rather than showing it raw', () => {
    expect(statusLabelOf(BOOKING_STATUS_LABELS, 'confirmed')).toBe('Confirmed');
    expect(statusLabelOf(BOOKING_STATUS_LABELS, 'on_hold')).toBe('On hold');
    expect(actionLabel('reservation.cancel')).toBe('Booking cancelled');
    expect(actionLabel('auth.login_failed')).toBe('Sign-in failed');
    expect(actionLabel('channel_listing.update')).toBe('Channel listing update');
    expect(recordKindLabel('reservation')).toBe('Booking');
    expect(recordKindLabel('unit')).toBe('Villa');
    expect(recordKindLabel('sync_run')).toBe('Sync run');
  });

  it('offers history groups that are usable as action prefixes', () => {
    for (const group of HISTORY_GROUPS) {
      expect(group.prefix).toMatch(/^[a-z_]+\.$/);
      expect(group.label).not.toMatch(/reservation|unit\b/i);
    }
    expect(new Set(HISTORY_GROUPS.map((group) => group.prefix)).size).toBe(HISTORY_GROUPS.length);
  });
});

describe('navigation', () => {
  /** docs/ARCHITECTURE.md, section 9: every dashboard route. */
  const ROUTES = [
    '/admin',
    '/admin/enquiries',
    '/admin/reservations',
    '/admin/calendar',
    '/admin/villas',
    '/admin/guests',
    '/admin/rates',
    '/admin/channels',
    '/admin/notifications',
    '/admin/confirm',
    '/admin/audit',
    '/admin/settings',
    '/admin/account',
  ];

  it('links to every section once, in plain words', () => {
    const items = allNavItems();
    expect(items.map((item) => item.href).sort()).toEqual([...ROUTES].sort());
    expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
    expect(items.map((item) => item.label)).toEqual([
      'Today',
      'Enquiries',
      'Bookings',
      'Calendar',
      'Guests',
      'Villas',
      'Rates',
      'Channels',
      'Notices',
      'To confirm',
      'History',
      'Settings',
      'My account',
    ]);
    expect(ADMIN_NAV[0]?.label).toBeUndefined();
    for (const group of ADMIN_NAV.slice(1)) expect(group.label).toBeTruthy();
  });

  it('keeps owner-only sections from a manager', () => {
    const forManager = allNavItems(navFor('manager')).map((item) => item.label);
    expect(forManager).not.toContain('Settings');
    expect(forManager).toContain('My account');
    expect(allNavItems(navFor('owner'))).toHaveLength(ROUTES.length);
  });

  it('puts the four screens used most in the phone bar, in order', () => {
    expect(QUICK_NAV_KEYS).toHaveLength(4);
    expect(quickNavFor('manager').map((item) => item.label)).toEqual([
      'Today',
      'Enquiries',
      'Bookings',
      'Calendar',
    ]);
  });

  it('marks the open page, and the section a deeper page belongs to', () => {
    expect(currentState('/admin', '/admin')).toBe('page');
    expect(currentState('/admin/', '/admin')).toBe('page');
    expect(currentState('/admin/reservations', '/admin/reservations')).toBe('page');
    expect(currentState('/admin/reservations/new', '/admin/reservations')).toBe('section');
    expect(currentState('/admin/reservations/abc/edit', '/admin/reservations')).toBe('section');
    // Today is never "the section" of another page, though every path starts with /admin.
    expect(currentState('/admin/reservations', '/admin')).toBeNull();
    // A path that merely starts with the same letters is another section.
    expect(currentState('/admin/reservations-archive', '/admin/reservations')).toBeNull();
    expect(currentState('/admin/guests', '/admin/reservations')).toBeNull();
  });

  it('names the section of a path', () => {
    expect(sectionLabel('/admin')).toBe('Today');
    expect(sectionLabel('/admin/reservations/123')).toBe('Bookings');
    expect(sectionLabel('/admin/nowhere')).toBeNull();
  });
});
