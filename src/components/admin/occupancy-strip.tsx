import { formatVillaCount } from '@/lib/admin/format';
import type { NightAvailability } from '@/lib/booking/types';
import { formatDate, parseDate, weekdayOf, type CalendarDate } from '@/lib/dates';
import styles from './admin.module.css';

export interface OccupancyStripProps {
  /** One entry per night, in order (`DashboardSummary.occupancy`, or `countFreeUnitsPerNight`). */
  nights: readonly NightAvailability[];
  /** Today at the property: its night is outlined. */
  today: CalendarDate;
  /** Names the strip for screen readers. */
  label?: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * The coming nights at a glance: for each night, how many of the villas in
 * service are taken. The figure is written out ("3 of 5"), so the strip reads
 * without colour; the small marks under it repeat the figure for the eye. On a
 * phone the nights wrap into rows of seven: one week under the other.
 */
export function OccupancyStrip({
  nights,
  today,
  label = 'Villas taken on each of the coming nights',
}: OccupancyStripProps) {
  return (
    <ol className={styles.nights} aria-label={label}>
      {nights.map((night) => {
        const inService = night.sellableUnits;
        const taken = Math.max(0, inService - night.freeUnits);
        const full = inService > 0 && night.freeUnits === 0;
        const weekday = weekdayOf(night.date);
        const weekend = weekday === 5 || weekday === 6;
        const dayOfMonth = parseDate(night.date)?.day ?? 0;
        return (
          <li
            key={night.date}
            className={styles.night}
            data-today={night.date === today ? '' : undefined}
            data-weekend={weekend ? '' : undefined}
            data-full={full ? '' : undefined}
          >
            <span className="sr-only">
              {formatDate(night.date, 'weekday-short')}
              {night.date === today ? ' (tonight)' : ''}: {taken} of {formatVillaCount(inService)}{' '}
              taken{full ? ', full' : `, ${night.freeUnits} free`}.
            </span>
            <span aria-hidden="true" className={styles.nightWeekday}>
              {WEEKDAYS[weekday]}
            </span>
            <span aria-hidden="true" className={styles.nightDay}>
              {dayOfMonth}
            </span>
            <span aria-hidden="true" className={styles.nightCount}>
              {taken}
            </span>
            <span aria-hidden="true" className={full ? styles.nightFull : styles.nightOf}>
              {full ? 'Full' : `of ${inService}`}
            </span>
            <span aria-hidden="true" className={styles.nightMarks}>
              {Array.from({ length: Math.min(inService, 12) }, (_, index) => (
                <span
                  key={index}
                  className={styles.nightMark}
                  data-taken={index < taken ? '' : undefined}
                />
              ))}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
