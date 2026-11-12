import { describe, expect, it } from 'vitest';
import {
  formatExactTime,
  formatGuestCount,
  formatMoney,
  formatRelativeDay,
  formatRelativeTime,
  formatStay,
  formatVillaCount,
  formatVillaNames,
  formatWaiting,
  groupIndian,
  mailtoHref,
  minorToRupeesInput,
  telHref,
} from '@/lib/admin/format';

/** A moment given as wall-clock time at the property (Asia/Kolkata is UTC+5:30, no daylight saving). */
function ist(text: string): Date {
  return new Date(`${text}+05:30`);
}

describe('money', () => {
  it('groups digits the Indian way', () => {
    expect(groupIndian('0')).toBe('0');
    expect(groupIndian('999')).toBe('999');
    expect(groupIndian('1000')).toBe('1,000');
    expect(groupIndian('12000')).toBe('12,000');
    expect(groupIndian('120000')).toBe('1,20,000');
    expect(groupIndian('1234567')).toBe('12,34,567');
    expect(groupIndian('123456789')).toBe('12,34,56,789');
  });

  it('writes paise as rupees without floating point', () => {
    expect(formatMoney(1_200_000)).toBe('Rs 12,000');
    expect(formatMoney(12_000_000)).toBe('Rs 1,20,000');
    expect(formatMoney(1_250_050)).toBe('Rs 12,500.50');
    expect(formatMoney(5)).toBe('Rs 0.05');
    expect(formatMoney(0)).toBe('Rs 0');
    expect(formatMoney(-250_000)).toBe('-Rs 2,500');
    expect(formatMoney(2_000_000_000)).toBe('Rs 2,00,00,000');
    expect(formatMoney(1999)).toBe('Rs 19.99');
    expect(formatMoney(100_000, 'usd')).toBe('USD 1,000');
  });

  it('refuses an amount that is not whole paise', () => {
    expect(() => formatMoney(12.5)).toThrow(RangeError);
    expect(() => formatMoney(Number.NaN)).toThrow(RangeError);
  });

  it('gives the text of an amount field back from paise', () => {
    expect(minorToRupeesInput(1_200_000)).toBe('12000');
    expect(minorToRupeesInput(1_250_050)).toBe('12500.50');
    expect(minorToRupeesInput(0)).toBe('0');
    expect(minorToRupeesInput(null)).toBe('');
    expect(minorToRupeesInput(undefined)).toBe('');
  });
});

describe('stays and people', () => {
  it('writes a stay with its nights; the last day is the day of leaving', () => {
    expect(formatStay('2027-02-12', '2027-02-14')).toBe('Fri 12 Feb to Sun 14 Feb 2027, 2 nights');
    expect(formatStay('2027-02-12', '2027-02-13')).toBe('Fri 12 Feb to Sat 13 Feb 2027, 1 night');
    expect(formatStay('2026-12-30', '2027-01-02')).toBe(
      'Wed 30 Dec 2026 to Sat 2 Jan 2027, 3 nights',
    );
  });

  it('counts guests and villas in words', () => {
    expect(formatGuestCount(1)).toBe('1 adult');
    expect(formatGuestCount(2, 0)).toBe('2 adults');
    expect(formatGuestCount(2, 1)).toBe('2 adults, 1 child');
    expect(formatGuestCount(1, 3)).toBe('1 adult, 3 children');
    expect(formatVillaCount(1)).toBe('1 villa');
    expect(formatVillaCount(5)).toBe('5 villas');
    expect(formatVillaNames([])).toBe('No villa');
    expect(formatVillaNames([{ name: 'Villa 1' }])).toBe('Villa 1');
    expect(formatVillaNames([{ name: 'Villa 1' }, { name: 'Villa 3' }])).toBe(
      'Villa 1 and Villa 3',
    );
    expect(formatVillaNames([{ name: 'Villa 1' }, { name: 'Villa 2' }, { name: 'Villa 4' }])).toBe(
      'Villa 1, Villa 2 and Villa 4',
    );
  });

  it('builds a tel: link only from a number that can be dialled', () => {
    expect(telHref('98765 43210')).toBe('tel:+919876543210');
    expect(telHref('+91-98765-43210')).toBe('tel:+919876543210');
    expect(telHref('+44 20 7946 0958')).toBe('tel:+442079460958');
    expect(telHref('')).toBeNull();
    expect(telHref(null)).toBeNull();
    expect(telHref('call me')).toBeNull();
  });

  it('builds a mailto: link only from one plain address', () => {
    expect(mailtoHref(' asha@example.com ')).toBe('mailto:asha@example.com');
    expect(mailtoHref('asha@example.com, other@example.com')).toBeNull();
    expect(mailtoHref('Asha <asha@example.com>')).toBeNull();
    // Nothing typed into a guest record can add a recipient or a subject to the link.
    expect(mailtoHref('asha@example.com?subject=x&bcc=y@example.com')).toBeNull();
    expect(mailtoHref('asha@example.com%0Abcc:x@example.com')).toBeNull();
    expect(mailtoHref('not an address')).toBeNull();
    expect(mailtoHref(null)).toBeNull();
  });
});

describe('days relative to today', () => {
  it('names the near days and counts the far ones', () => {
    expect(formatRelativeDay('2026-11-12', '2026-11-12')).toBe('today');
    expect(formatRelativeDay('2026-11-13', '2026-11-12')).toBe('tomorrow');
    expect(formatRelativeDay('2026-11-11', '2026-11-12')).toBe('yesterday');
    expect(formatRelativeDay('2026-11-17', '2026-11-12')).toBe('in 5 days');
    expect(formatRelativeDay('2026-11-07', '2026-11-12')).toBe('5 days ago');
    expect(formatRelativeDay('2027-01-01', '2026-12-31')).toBe('tomorrow');
  });
});

describe('moments relative to now, at the property', () => {
  it('counts minutes, then hours within the same day', () => {
    const now = ist('2026-11-12T14:05:00');
    expect(formatRelativeTime(ist('2026-11-12T14:04:40'), now)).toBe('just now');
    expect(formatRelativeTime(ist('2026-11-12T14:04:00'), now)).toBe('1 minute ago');
    expect(formatRelativeTime(ist('2026-11-12T13:40:00'), now)).toBe('25 minutes ago');
    expect(formatRelativeTime(ist('2026-11-12T13:05:00'), now)).toBe('1 hour ago');
    expect(formatRelativeTime(ist('2026-11-12T08:00:00'), now)).toBe('6 hours ago');
  });

  it('is right across midnight in Asia/Kolkata', () => {
    // Ten past midnight: twenty minutes ago is still "20 minutes ago", though the date changed.
    expect(formatRelativeTime(ist('2026-11-11T23:50:00'), ist('2026-11-12T00:10:00'))).toBe(
      '20 minutes ago',
    );
    // Two hours ago, but on the day before: "yesterday", not "2 hours ago".
    expect(formatRelativeTime(ist('2026-11-11T22:30:00'), ist('2026-11-12T00:30:00'))).toBe(
      'yesterday, 22:30',
    );
    // One minute to midnight: something from that morning is today, 23 hours ago.
    expect(formatRelativeTime(ist('2026-11-12T00:30:00'), ist('2026-11-12T23:59:00'))).toBe(
      '23 hours ago',
    );
    // 08:00: something from 23:50 was yesterday, though only eight hours have passed.
    expect(formatRelativeTime(ist('2026-11-11T23:50:00'), ist('2026-11-12T08:00:00'))).toBe(
      'yesterday, 23:50',
    );
  });

  it('does not depend on the time zone of the server', () => {
    // 19:00 UTC on the 11th is 00:30 on the 12th at the property; 18:20 UTC is 23:50 on the 11th.
    const now = new Date('2026-11-11T20:00:00Z'); // 01:30 on the 12th, IST
    expect(formatRelativeTime(new Date('2026-11-11T18:20:00Z'), now)).toBe('yesterday, 23:50');
    expect(formatRelativeTime(new Date('2026-11-11T19:00:00Z'), now)).toBe('1 hour ago');
  });

  it('counts days within the week by the calendar, then gives the date', () => {
    const now = ist('2026-11-12T09:00:00');
    expect(formatRelativeTime(ist('2026-11-10T23:00:00'), now)).toBe('2 days ago');
    expect(formatRelativeTime(ist('2026-11-06T12:00:00'), now)).toBe('6 days ago');
    expect(formatRelativeTime(ist('2026-11-05T12:00:00'), now)).toBe('5 Nov 2026');
    expect(formatRelativeTime(ist('2025-12-31T12:00:00'), now)).toBe('31 Dec 2025');
  });

  it('gives the exact moment for something in the future (a clock that is slightly off)', () => {
    expect(formatRelativeTime(ist('2026-11-12T09:05:00'), ist('2026-11-12T09:00:00'))).toBe(
      '12 Nov 2026, 09:05',
    );
    expect(formatExactTime(new Date('2026-11-11T18:20:00Z'))).toBe('11 Nov 2026, 23:50');
  });
});

describe('waiting time', () => {
  it('is elapsed time, not calendar days', () => {
    const since = ist('2026-11-11T23:00:00');
    expect(formatWaiting(since, ist('2026-11-11T23:00:20'))).toBe('under a minute');
    expect(formatWaiting(since, ist('2026-11-11T23:01:00'))).toBe('1 minute');
    expect(formatWaiting(since, ist('2026-11-11T23:45:00'))).toBe('45 minutes');
    // Nine hours overnight is nine hours, not "a day".
    expect(formatWaiting(since, ist('2026-11-12T08:00:00'))).toBe('9 hours');
    expect(formatWaiting(since, ist('2026-11-12T22:59:00'))).toBe('23 hours');
    expect(formatWaiting(since, ist('2026-11-12T23:00:00'))).toBe('1 day');
    expect(formatWaiting(since, ist('2026-11-14T22:00:00'))).toBe('2 days');
    expect(formatWaiting(since, ist('2026-11-11T22:00:00'))).toBe('under a minute');
  });
});
