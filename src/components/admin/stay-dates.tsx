import clsx from 'clsx';
import { formatRelativeDay } from '@/lib/admin/format';
import {
  formatDate,
  formatDateRange,
  formatNights,
  isBefore,
  isSameDate,
  nightsBetween,
  type CalendarDate,
} from '@/lib/dates';

export interface StayDatesProps {
  /** Day of arrival, 'YYYY-MM-DD'. */
  checkIn: CalendarDate;
  /** Day of leaving, 'YYYY-MM-DD' (not a night of the stay). */
  checkOut: CalendarDate;
  /**
   * Today at the property (`todayInTimeZone()`), when the line should also say
   * how near the arrival is: "arrives tomorrow", "arrived 2 days ago".
   */
  today?: CalendarDate;
  /** `inline`: one line. `stacked`: the dates above the nights, for a table cell or a card. */
  layout?: 'inline' | 'stacked';
  className?: string;
}

function arrivalNote(checkIn: CalendarDate, checkOut: CalendarDate, today: CalendarDate): string {
  if (isBefore(today, checkIn)) return `arrives ${formatRelativeDay(checkIn, today)}`;
  if (isSameDate(today, checkIn)) return 'arrives today';
  if (isBefore(today, checkOut)) return `leaves ${formatRelativeDay(checkOut, today)}`;
  if (isSameDate(today, checkOut)) return 'leaves today';
  return `left ${formatRelativeDay(checkOut, today)}`;
}

/**
 * A stay in words: "Fri 12 Feb to Sun 14 Feb 2027, 2 nights". The dates are
 * calendar days at the property and are never passed through a JavaScript Date.
 */
export function StayDates({
  checkIn,
  checkOut,
  today,
  layout = 'inline',
  className,
}: StayDatesProps) {
  const nights = formatNights(nightsBetween(checkIn, checkOut));
  const range = (
    <>
      <time dateTime={checkIn}>{formatRangeStart(checkIn, checkOut)}</time> to{' '}
      <time dateTime={checkOut}>{formatDate(checkOut, 'weekday')}</time>
    </>
  );
  const note = today ? arrivalNote(checkIn, checkOut, today) : null;

  if (layout === 'stacked') {
    return (
      <span className={clsx('flex flex-col', className)}>
        <span className="font-semibold whitespace-nowrap text-ink">{range}</span>
        <span className="text-xs text-ink-muted">
          {nights}
          {note ? `, ${note}` : null}
        </span>
      </span>
    );
  }
  return (
    <span className={className}>
      {range}, {nights}
      {note ? <span className="text-ink-muted"> ({note})</span> : null}
    </span>
  );
}

/** The first half of formatDateRange: the year is left out when both days share it. */
function formatRangeStart(checkIn: CalendarDate, checkOut: CalendarDate): string {
  const whole = formatDateRange(checkIn, checkOut);
  return whole.slice(0, whole.indexOf(' to '));
}
