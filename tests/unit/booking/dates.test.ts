import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  assertDate,
  compareDates,
  dateInTimeZone,
  daysBetween,
  daysInMonth,
  eachDate,
  earliest,
  firstDayOfMonth,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatMonth,
  formatNights,
  fromDayNumber,
  isAfter,
  isBefore,
  isDateInRange,
  isLeapYear,
  isSameDate,
  isValidDate,
  isValidMonth,
  iterateDates,
  lastDayOfMonth,
  latest,
  monthGrid,
  monthOf,
  monthRange,
  nightsBetween,
  parseDate,
  PROPERTY_TIME_ZONE,
  rangesOverlap,
  toDateString,
  toDayNumber,
  todayInTimeZone,
  weekdayLabels,
  weekdayOf,
} from '@/lib/dates';

/** Reference implementation for cross-checking: UTC has no clock changes. */
function utcDate(dayNumber: number): string {
  return new Date(dayNumber * 86_400_000).toISOString().slice(0, 10);
}

describe('validating and parsing', () => {
  it('accepts real calendar days', () => {
    for (const date of ['2027-02-14', '2026-12-31', '2027-01-01', '2028-02-29', '2000-02-29']) {
      expect(isValidDate(date), date).toBe(true);
    }
    expect(parseDate('2027-02-14')).toEqual({ year: 2027, month: 2, day: 14 });
  });

  it('rejects days that do not exist', () => {
    const invalid = [
      '2027-02-29', // not a leap year
      '1900-02-29', // century that is not a leap year
      '2100-02-29',
      '2027-02-30',
      '2027-04-31',
      '2027-06-31',
      '2027-09-31',
      '2027-11-31',
      '2027-13-01',
      '2027-00-10',
      '2027-01-00',
      '2027-01-32',
      '0000-01-01',
    ];
    for (const date of invalid) {
      expect(isValidDate(date), date).toBe(false);
      expect(parseDate(date), date).toBeNull();
    }
  });

  it('rejects everything that is not exactly YYYY-MM-DD', () => {
    const invalid: unknown[] = [
      '',
      '2027-2-14',
      '2027-02-14 ',
      ' 2027-02-14',
      '2027-02-14T00:00:00Z',
      '14-02-2027',
      '14/02/2027',
      '20270214',
      '2027-02-1４',
      '２０２７-02-14',
      'tomorrow',
      null,
      undefined,
      20270214,
      new Date('2027-02-14T00:00:00Z'),
      { year: 2027, month: 2, day: 14 },
    ];
    for (const value of invalid) {
      expect(isValidDate(value), String(value)).toBe(false);
    }
  });

  it('assertDate returns the date or throws', () => {
    expect(assertDate('2027-02-14')).toBe('2027-02-14');
    expect(() => assertDate('2027-02-30')).toThrow(RangeError);
    expect(() => assertDate(undefined)).toThrow(RangeError);
  });

  it('builds date strings from parts and refuses impossible parts', () => {
    expect(toDateString({ year: 2027, month: 2, day: 14 })).toBe('2027-02-14');
    expect(toDateString({ year: 987, month: 1, day: 5 })).toBe('0987-01-05');
    expect(() => toDateString({ year: 2027, month: 2, day: 29 })).toThrow(RangeError);
    expect(() => toDateString({ year: 2027, month: 13, day: 1 })).toThrow(RangeError);
    expect(() => toDateString({ year: 2027, month: 1.5, day: 1 })).toThrow(RangeError);
    expect(() => toDateString({ year: Number.NaN, month: 1, day: 1 })).toThrow(RangeError);
  });

  it('knows leap years and month lengths', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2100)).toBe(false);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect([1, 3, 5, 7, 8, 10, 12].map((month) => daysInMonth(2027, month))).toEqual(
      Array(7).fill(31),
    );
    expect([4, 6, 9, 11].map((month) => daysInMonth(2027, month))).toEqual(Array(4).fill(30));
    expect(() => daysInMonth(2027, 0)).toThrow(RangeError);
    expect(() => daysInMonth(2027, 13)).toThrow(RangeError);
  });
});

describe('day numbers', () => {
  it('counts from 1 January 1970', () => {
    expect(toDayNumber('1970-01-01')).toBe(0);
    expect(toDayNumber('1970-01-02')).toBe(1);
    expect(toDayNumber('1969-12-31')).toBe(-1);
    expect(toDayNumber('2000-01-01')).toBe(10_957);
    expect(toDayNumber('2000-03-01')).toBe(11_017);
    expect(fromDayNumber(0)).toBe('1970-01-01');
    expect(fromDayNumber(-1)).toBe('1969-12-31');
    expect(fromDayNumber(10_957)).toBe('2000-01-01');
  });

  it('agrees with UTC arithmetic for every day from 1900 to 2100', () => {
    const start = toDayNumber('1900-01-01');
    const end = toDayNumber('2100-12-31');
    expect(start).toBe(-25_567);
    for (let day = start; day <= end; day += 1) {
      const date = fromDayNumber(day);
      if (date !== utcDate(day) || toDayNumber(date) !== day) {
        expect.fail(`day ${day}: got ${date}, expected ${utcDate(day)}`);
      }
    }
  });

  it('round-trips across the whole supported range', () => {
    const first = toDayNumber('0001-01-01');
    const last = toDayNumber('9999-12-31');
    for (let day = first; day <= last; day += 997) {
      expect(toDayNumber(fromDayNumber(day))).toBe(day);
    }
    expect(fromDayNumber(first)).toBe('0001-01-01');
    expect(fromDayNumber(last)).toBe('9999-12-31');
  });

  it('refuses dates outside years 1 to 9999 and fractions of a day', () => {
    expect(() => fromDayNumber(toDayNumber('0001-01-01') - 1)).toThrow(RangeError);
    expect(() => fromDayNumber(toDayNumber('9999-12-31') + 1)).toThrow(RangeError);
    expect(() => fromDayNumber(1.5)).toThrow(RangeError);
    expect(() => toDayNumber('2027-02-30')).toThrow(RangeError);
  });
});

describe('adding days', () => {
  it('moves within a month', () => {
    expect(addDays('2027-03-01', 2)).toBe('2027-03-03');
    expect(addDays('2027-03-03', -2)).toBe('2027-03-01');
    expect(addDays('2027-03-03', 0)).toBe('2027-03-03');
  });

  it('crosses month boundaries of every length', () => {
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2027-04-30', 1)).toBe('2027-05-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2027-05-01', -1)).toBe('2027-04-30');
  });

  it('crosses year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-12-30', 5)).toBe('2027-01-04');
    expect(addDays('2026-11-12', 365)).toBe('2027-11-12');
  });

  it('handles the leap day', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 366)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 365)).toBe('2029-02-28');
    expect(addDays('2000-02-28', 2)).toBe('2000-03-01');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
  });

  it('refuses invalid input instead of guessing', () => {
    expect(() => addDays('2027-02-30', 1)).toThrow(RangeError);
    expect(() => addDays('2027-02-14', 0.5)).toThrow(RangeError);
    expect(() => addDays('2027-02-14', Number.NaN)).toThrow(RangeError);
  });
});

describe('nights and comparison', () => {
  it('counts nights with an exclusive check-out', () => {
    expect(nightsBetween('2027-03-01', '2027-03-03')).toBe(2);
    expect(nightsBetween('2027-03-01', '2027-03-02')).toBe(1);
    expect(nightsBetween('2027-03-01', '2027-03-01')).toBe(0);
    expect(nightsBetween('2027-03-03', '2027-03-01')).toBe(-2);
  });

  it('counts nights across month, year and leap-day boundaries', () => {
    expect(nightsBetween('2027-01-30', '2027-02-02')).toBe(3);
    expect(nightsBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(nightsBetween('2028-02-27', '2028-03-02')).toBe(4);
    expect(nightsBetween('2027-02-27', '2027-03-02')).toBe(3);
    expect(daysBetween('2027-01-01', '2028-01-01')).toBe(365);
    expect(daysBetween('2028-01-01', '2029-01-01')).toBe(366);
  });

  it('compares dates', () => {
    expect(compareDates('2027-03-01', '2027-03-02')).toBe(-1);
    expect(compareDates('2027-03-02', '2027-03-01')).toBe(1);
    expect(compareDates('2027-03-01', '2027-03-01')).toBe(0);
    expect(compareDates('2026-12-31', '2027-01-01')).toBe(-1);
    expect(isBefore('2026-12-31', '2027-01-01')).toBe(true);
    expect(isAfter('2026-12-31', '2027-01-01')).toBe(false);
    expect(isSameDate('2027-01-01', '2027-01-01')).toBe(true);
    expect(earliest('2027-03-05', '2027-03-01')).toBe('2027-03-01');
    expect(latest('2027-03-05', '2027-03-01')).toBe('2027-03-05');
    expect(['2027-03-02', '2026-12-31', '2027-01-15'].sort(compareDates)).toEqual([
      '2026-12-31',
      '2027-01-15',
      '2027-03-02',
    ]);
  });

  it('treats ranges as half-open', () => {
    expect(isDateInRange('2027-03-01', '2027-03-01', '2027-03-03')).toBe(true);
    expect(isDateInRange('2027-03-02', '2027-03-01', '2027-03-03')).toBe(true);
    expect(isDateInRange('2027-03-03', '2027-03-01', '2027-03-03')).toBe(false);
    expect(isDateInRange('2027-02-28', '2027-03-01', '2027-03-03')).toBe(false);
  });

  it('lets back-to-back stays touch without overlapping', () => {
    expect(rangesOverlap('2027-03-01', '2027-03-03', '2027-03-03', '2027-03-05')).toBe(false);
    expect(rangesOverlap('2027-03-03', '2027-03-05', '2027-03-01', '2027-03-03')).toBe(false);
    expect(rangesOverlap('2027-03-01', '2027-03-04', '2027-03-03', '2027-03-05')).toBe(true);
    expect(rangesOverlap('2027-03-01', '2027-03-10', '2027-03-03', '2027-03-05')).toBe(true);
    expect(rangesOverlap('2027-03-03', '2027-03-05', '2027-03-01', '2027-03-10')).toBe(true);
    expect(rangesOverlap('2027-03-01', '2027-03-03', '2027-03-01', '2027-03-03')).toBe(true);
    expect(rangesOverlap('2026-12-30', '2027-01-01', '2027-01-01', '2027-01-03')).toBe(false);
  });
});

describe('weekdays', () => {
  it('names the weekday of known days', () => {
    expect(weekdayOf('1970-01-01')).toBe(4); // Thursday
    expect(weekdayOf('2000-01-01')).toBe(6); // Saturday
    expect(weekdayOf('2026-11-12')).toBe(4); // Thursday
    expect(weekdayOf('2027-02-14')).toBe(0); // Sunday
    expect(weekdayOf('2028-02-29')).toBe(2); // Tuesday
    expect(weekdayOf('1969-12-31')).toBe(3); // Wednesday
    expect(weekdayOf('1900-01-01')).toBe(1); // Monday
  });

  it('agrees with UTC for a run of days either side of 1970', () => {
    for (let day = -800; day <= 800; day += 1) {
      const expected = new Date(day * 86_400_000).getUTCDay();
      expect(weekdayOf(fromDayNumber(day))).toBe(expected);
    }
  });
});

describe('iterating a range', () => {
  it('lists the nights of a stay', () => {
    expect(eachDate('2027-03-01', '2027-03-03')).toEqual(['2027-03-01', '2027-03-02']);
    expect(eachDate('2027-03-01', '2027-03-02')).toEqual(['2027-03-01']);
  });

  it('is empty for an empty or reversed range', () => {
    expect(eachDate('2027-03-01', '2027-03-01')).toEqual([]);
    expect(eachDate('2027-03-03', '2027-03-01')).toEqual([]);
  });

  it('walks across month, year and leap-day boundaries', () => {
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(eachDate('2028-02-27', '2028-03-02')).toEqual([
      '2028-02-27',
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
    ]);
    expect(eachDate('2027-01-01', '2028-01-01')).toHaveLength(365);
    expect(eachDate('2028-01-01', '2029-01-01')).toHaveLength(366);
  });

  it('can be consumed lazily', () => {
    const seen: string[] = [];
    for (const date of iterateDates('2027-01-30', '2027-12-31')) {
      seen.push(date);
      if (seen.length === 3) break;
    }
    expect(seen).toEqual(['2027-01-30', '2027-01-31', '2027-02-01']);
  });
});

describe('today in the property time zone', () => {
  it('uses Asia/Kolkata by default', () => {
    expect(PROPERTY_TIME_ZONE).toBe('Asia/Kolkata');
  });

  it('is already tomorrow in India from 18:30 UTC', () => {
    expect(dateInTimeZone(new Date('2026-11-12T18:29:59.999Z'))).toBe('2026-11-12');
    expect(dateInTimeZone(new Date('2026-11-12T18:30:00.000Z'))).toBe('2026-11-13');
    expect(dateInTimeZone(new Date('2026-11-12T00:00:00.000Z'))).toBe('2026-11-12');
  });

  it('rolls over month, year and leap-day boundaries at midnight in India', () => {
    expect(dateInTimeZone(new Date('2026-11-30T18:30:00Z'))).toBe('2026-12-01');
    expect(dateInTimeZone(new Date('2026-12-31T18:29:59Z'))).toBe('2026-12-31');
    expect(dateInTimeZone(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
    expect(dateInTimeZone(new Date('2028-02-28T18:30:00Z'))).toBe('2028-02-29');
    expect(dateInTimeZone(new Date('2028-02-29T18:30:00Z'))).toBe('2028-03-01');
    expect(dateInTimeZone(new Date('2027-02-28T18:30:00Z'))).toBe('2027-03-01');
  });

  it('gives the day in whichever zone is asked for', () => {
    const instant = new Date('2026-11-12T20:00:00Z');
    expect(dateInTimeZone(instant, 'UTC')).toBe('2026-11-12');
    expect(dateInTimeZone(instant, 'Asia/Kolkata')).toBe('2026-11-13');
    expect(dateInTimeZone(instant, 'America/Los_Angeles')).toBe('2026-11-12');
    expect(dateInTimeZone(new Date('2026-11-12T03:00:00Z'), 'America/Los_Angeles')).toBe(
      '2026-11-11',
    );
    expect(dateInTimeZone(new Date('2026-11-12T11:30:00Z'), 'Pacific/Kiritimati')).toBe(
      '2026-11-13',
    );
  });

  it('todayInTimeZone reads the clock it is given', () => {
    expect(todayInTimeZone(PROPERTY_TIME_ZONE, new Date('2026-12-31T19:00:00Z'))).toBe(
      '2027-01-01',
    );
    expect(todayInTimeZone('UTC', new Date('2026-12-31T19:00:00Z'))).toBe('2026-12-31');
    expect(isValidDate(todayInTimeZone())).toBe(true);
    expect(todayInTimeZone()).toBe(dateInTimeZone(new Date()));
  });

  it('refuses an invalid instant or an unknown zone', () => {
    expect(() => dateInTimeZone(new Date(Number.NaN))).toThrow(RangeError);
    expect(() => dateInTimeZone(new Date(), 'Mars/Olympus_Mons')).toThrow(RangeError);
  });
});

describe('display', () => {
  it('formats a date for people', () => {
    expect(formatDate('2027-02-14')).toBe('Sun 14 Feb 2027');
    expect(formatDate('2027-02-14', 'weekday')).toBe('Sun 14 Feb 2027');
    expect(formatDate('2027-02-14', 'medium')).toBe('14 Feb 2027');
    expect(formatDate('2027-02-14', 'long')).toBe('Sunday, 14 February 2027');
    expect(formatDate('2027-02-14', 'short')).toBe('14 Feb');
    expect(formatDate('2027-02-14', 'weekday-short')).toBe('Sun 14 Feb');
  });

  it('does not pad the day and covers every month and weekday', () => {
    expect(formatDate('2027-03-01')).toBe('Mon 1 Mar 2027');
    expect(formatDate('2026-12-31')).toBe('Thu 31 Dec 2026');
    expect(formatDate('2027-01-01')).toBe('Fri 1 Jan 2027');
    expect(formatDate('2028-02-29')).toBe('Tue 29 Feb 2028');
    const months = Array.from({ length: 12 }, (_, index) =>
      formatDate(toDateString({ year: 2027, month: index + 1, day: 15 }), 'medium'),
    );
    expect(months).toEqual([
      '15 Jan 2027',
      '15 Feb 2027',
      '15 Mar 2027',
      '15 Apr 2027',
      '15 May 2027',
      '15 Jun 2027',
      '15 Jul 2027',
      '15 Aug 2027',
      '15 Sep 2027',
      '15 Oct 2027',
      '15 Nov 2027',
      '15 Dec 2027',
    ]);
    const week = eachDate('2027-02-14', '2027-02-21').map((date) =>
      formatDate(date, 'weekday-short'),
    );
    expect(week).toEqual([
      'Sun 14 Feb',
      'Mon 15 Feb',
      'Tue 16 Feb',
      'Wed 17 Feb',
      'Thu 18 Feb',
      'Fri 19 Feb',
      'Sat 20 Feb',
    ]);
  });

  it('formats a range, giving the year once when it is shared', () => {
    expect(formatDateRange('2027-02-14', '2027-02-16')).toBe('Sun 14 Feb to Tue 16 Feb 2027');
    expect(formatDateRange('2026-12-30', '2027-01-02')).toBe('Wed 30 Dec 2026 to Sat 2 Jan 2027');
  });

  it('formats nights, months and instants', () => {
    expect(formatNights(1)).toBe('1 night');
    expect(formatNights(2)).toBe('2 nights');
    expect(formatMonth('2027-02')).toBe('February 2027');
    expect(formatDateTime(new Date('2026-11-12T08:35:00Z'))).toBe('12 Nov 2026, 14:05');
    expect(formatDateTime(new Date('2026-12-31T18:30:00Z'))).toBe('1 Jan 2027, 00:00');
    expect(formatDateTime(new Date('2026-11-12T08:35:00Z'), 'UTC')).toBe('12 Nov 2026, 08:35');
  });

  it('refuses to format something that is not a date', () => {
    expect(() => formatDate('14 Feb 2027')).toThrow(RangeError);
    expect(() => formatMonth('2027-13')).toThrow(RangeError);
  });
});

describe('months', () => {
  it('finds the month of a date and its first and last day', () => {
    expect(monthOf('2027-02-14')).toBe('2027-02');
    expect(firstDayOfMonth('2027-02')).toBe('2027-02-01');
    expect(lastDayOfMonth('2027-02')).toBe('2027-02-28');
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29');
    expect(lastDayOfMonth('2027-04')).toBe('2027-04-30');
    expect(lastDayOfMonth('2027-12')).toBe('2027-12-31');
  });

  it('validates month strings', () => {
    expect(isValidMonth('2027-02')).toBe(true);
    expect(isValidMonth('2027-12')).toBe(true);
    expect(isValidMonth('2027-13')).toBe(false);
    expect(isValidMonth('2027-00')).toBe(false);
    expect(isValidMonth('2027-2')).toBe(false);
    expect(isValidMonth('2027-02-01')).toBe(false);
    expect(isValidMonth(202702)).toBe(false);
    expect(() => firstDayOfMonth('2027-13')).toThrow(RangeError);
  });

  it('adds months across year boundaries', () => {
    expect(addMonths('2027-02', 1)).toBe('2027-03');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-11', 14)).toBe('2028-01');
    expect(addMonths('2027-03', -15)).toBe('2025-12');
    expect(addMonths('2027-03', 0)).toBe('2027-03');
    expect(() => addMonths('2027-03', 0.5)).toThrow(RangeError);
  });

  it('gives the half-open range of a month', () => {
    expect(monthRange('2027-02')).toEqual({ startsOn: '2027-02-01', endsOn: '2027-03-01' });
    expect(monthRange('2026-12')).toEqual({ startsOn: '2026-12-01', endsOn: '2027-01-01' });
    expect(monthRange('2028-02')).toEqual({ startsOn: '2028-02-01', endsOn: '2028-03-01' });
  });
});

describe('month grid', () => {
  it('draws a month that fits exactly into four weeks', () => {
    // February 2027 starts on a Monday and has 28 days.
    const grid = monthGrid('2027-02');
    expect(grid.weeks).toHaveLength(4);
    expect(grid.weeks.flat().every((cell) => cell.inMonth)).toBe(true);
    expect(grid.weeks[0]?.[0]).toEqual({ date: '2027-02-01', day: 1, weekday: 1, inMonth: true });
    expect(grid.weeks[3]?.[6]?.date).toBe('2027-02-28');
    expect(grid.weekdays.map((heading) => heading.short)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
  });

  it('fills the first and last week with the neighbouring months', () => {
    // November 2026 starts on a Sunday: with Monday weeks it needs six rows.
    const grid = monthGrid('2026-11');
    expect(grid.weeks).toHaveLength(6);
    expect(grid.weeks[0]?.map((cell) => cell.date)).toEqual([
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
    ]);
    expect(grid.weeks[0]?.map((cell) => cell.inMonth)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(grid.weeks[5]?.[0]?.date).toBe('2026-11-30');
    expect(grid.weeks[5]?.[6]).toEqual({
      date: '2026-12-06',
      day: 6,
      weekday: 0,
      inMonth: false,
    });
  });

  it('crosses the year boundary', () => {
    const december = monthGrid('2026-12');
    expect(december.weeks.at(-1)?.map((cell) => cell.date)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    const january = monthGrid('2027-01');
    expect(january.weeks[0]?.[0]?.date).toBe('2026-12-28');
    expect(january.weeks[0]?.filter((cell) => cell.inMonth).map((cell) => cell.day)).toEqual([
      1, 2, 3,
    ]);
  });

  it('can start weeks on Sunday', () => {
    const grid = monthGrid('2026-11', { weekStartsOn: 0 });
    expect(grid.weeks).toHaveLength(5);
    expect(grid.weeks[0]?.[0]?.date).toBe('2026-11-01');
    expect(grid.weeks[4]?.[6]?.date).toBe('2026-12-05');
    expect(weekdayLabels(0).map((heading) => heading.long)[0]).toBe('Sunday');
    expect(weekdayLabels().map((heading) => heading.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  it('always returns whole weeks that contain every day of the month once', () => {
    for (let offset = 0; offset < 60; offset += 1) {
      const month = addMonths('2025-01', offset);
      for (const weekStartsOn of [0, 1, 6] as const) {
        const grid = monthGrid(month, { weekStartsOn });
        expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
        expect(grid.weeks.every((week) => week[0]?.weekday === weekStartsOn)).toBe(true);
        const inMonth = grid.weeks
          .flat()
          .filter((cell) => cell.inMonth)
          .map((cell) => cell.date);
        expect(inMonth).toEqual(eachDate(firstDayOfMonth(month), monthRange(month).endsOn));
        expect(grid.weeks[0]?.some((cell) => cell.inMonth)).toBe(true);
        expect(grid.weeks.at(-1)?.some((cell) => cell.inMonth)).toBe(true);
      }
    }
  });

  it('includes the leap day', () => {
    const grid = monthGrid('2028-02');
    const days = grid.weeks.flat().filter((cell) => cell.inMonth);
    expect(days).toHaveLength(29);
    expect(days.at(-1)?.date).toBe('2028-02-29');
  });
});
