'use client';

import clsx from 'clsx';
import { CalendarDays, CircleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Field } from '@/components/ui/field';
import { DateField } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import {
  addDays,
  compareDates,
  formatDateRange,
  formatNights,
  isValidDate,
  nightsBetween,
  type CalendarDate,
} from '@/lib/dates';
import {
  CHECK_OUT_ORDER_MESSAGE,
  FIELD_IDS,
  FIELD_LABELS,
  FORM_LIMITS,
} from '@/lib/enquiry/constants';
import styles from './booking.module.css';

export interface StayDatesProps {
  /** Today at the property, from the server. */
  today: CalendarDate;
  defaultCheckIn: string;
  defaultCheckOut: string;
  checkInError?: string;
  checkOutError?: string;
}

interface Stay {
  checkIn: string;
  checkOut: string;
}

/** Nights of a stay that could be sent as an enquiry, or null. */
function sendableNights(stay: Stay, today: CalendarDate): number | null {
  if (!isValidDate(stay.checkIn) || !isValidDate(stay.checkOut)) return null;
  if (compareDates(stay.checkIn, today) < 0) return null;
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  return nights >= 1 && nights <= FORM_LIMITS.maxNights ? nights : null;
}

interface HintAnswer {
  /** The stay the answer is about, so that an answer for other dates is never shown. */
  key: string;
  freeVillas: number;
}

/**
 * Asks the server how many villas are free for the stay. The owner decides
 * whether that is shown at all: while the switch is off the server says so, and
 * this hook stops asking for the rest of the visit to the page. It also stops
 * when the server cannot answer: the hint is an extra, never worth a second try.
 */
function useAvailabilityHint(stay: Stay, today: CalendarDate): number | null {
  const [answer, setAnswer] = useState<HintAnswer | null>(null);
  const switchedOff = useRef(false);
  const key = sendableNights(stay, today) === null ? null : `${stay.checkIn}/${stay.checkOut}`;

  useEffect(() => {
    if (key === null || switchedOff.current) return;
    const controller = new AbortController();
    // Wait until the visitor has settled on the dates.
    const timer = setTimeout(async () => {
      try {
        const [checkIn, checkOut] = key.split('/');
        const response = await fetch(`/api/availability?checkIn=${checkIn}&checkOut=${checkOut}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (response.status === 429 || response.status >= 500) {
          // Asked too often, or the calendar cannot be read: leave it for this visit.
          switchedOff.current = true;
        }
        if (!response.ok) return;
        const body: unknown = await response.json();
        if (typeof body !== 'object' || body === null) return;
        const { enabled, freeVillas } = body as { enabled?: unknown; freeVillas?: unknown };
        if (enabled === false) {
          switchedOff.current = true;
        } else if (enabled === true && typeof freeVillas === 'number' && freeVillas >= 0) {
          setAnswer({ key, freeVillas });
        }
      } catch {
        // The hint is an extra: the form works the same without it.
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return answer !== null && answer.key === key ? answer.freeVillas : null;
}

/**
 * The two date inputs. They are the browser's own, so they work before the page
 * is interactive and without JavaScript. With it, check-out follows check-in
 * (a stay keeps its length when its first day moves), the number of nights is
 * spelt out, and the optional availability hint appears when the owner allows it.
 */
export function StayDates({
  today,
  defaultCheckIn,
  defaultCheckOut,
  checkInError,
  checkOutError,
}: StayDatesProps) {
  const checkInInput = useRef<HTMLInputElement>(null);
  const checkOutInput = useRef<HTMLInputElement>(null);
  const [stay, setStay] = useState<Stay>({ checkIn: defaultCheckIn, checkOut: defaultCheckOut });
  const freeVillas = useAvailabilityHint(stay, today);

  const latestCheckIn = addDays(today, FORM_LIMITS.bookingWindowDays);
  const checkInInRange =
    isValidDate(stay.checkIn) &&
    compareDates(stay.checkIn, today) >= 0 &&
    compareDates(stay.checkIn, latestCheckIn) <= 0;
  const firstNight = checkInInRange ? stay.checkIn : today;
  const lastFirstNight = checkInInRange ? stay.checkIn : latestCheckIn;

  function readStay(): Stay {
    return {
      checkIn: checkInInput.current?.value ?? stay.checkIn,
      checkOut: checkOutInput.current?.value ?? stay.checkOut,
    };
  }

  function handleCheckInChange() {
    const next = readStay();
    const sensible =
      isValidDate(next.checkIn) &&
      compareDates(next.checkIn, today) >= 0 &&
      compareDates(next.checkIn, latestCheckIn) <= 0;
    // The first day moved to or past the last: move the last day too, keeping
    // the length of the stay when there was one.
    if (sensible && isValidDate(next.checkOut) && compareDates(next.checkOut, next.checkIn) <= 0) {
      const before =
        isValidDate(stay.checkIn) && isValidDate(stay.checkOut)
          ? nightsBetween(stay.checkIn, stay.checkOut)
          : 0;
      const nights = before >= 1 ? Math.min(before, FORM_LIMITS.maxNights) : FORM_LIMITS.minNights;
      next.checkOut = addDays(next.checkIn, nights);
      if (checkOutInput.current) checkOutInput.current.value = next.checkOut;
    }
    setStay(next);
  }

  const bothChosen = isValidDate(stay.checkIn) && isValidDate(stay.checkOut);
  const nights = bothChosen ? nightsBetween(stay.checkIn, stay.checkOut) : null;

  return (
    <>
      <div className={styles.pair}>
        <Field
          label={FIELD_LABELS.checkIn}
          id={FIELD_IDS.checkIn}
          hint="The day you arrive."
          error={checkInError}
          required
        >
          <DateField
            ref={checkInInput}
            name="checkIn"
            defaultValue={defaultCheckIn}
            min={today}
            max={latestCheckIn}
            onChange={handleCheckInChange}
          />
        </Field>
        <Field
          label={FIELD_LABELS.checkOut}
          id={FIELD_IDS.checkOut}
          hint="The day you leave."
          error={checkOutError}
          required
        >
          <DateField
            ref={checkOutInput}
            name="checkOut"
            defaultValue={defaultCheckOut}
            min={addDays(firstNight, FORM_LIMITS.minNights)}
            max={addDays(lastFirstNight, FORM_LIMITS.maxNights)}
            onChange={() => setStay(readStay())}
          />
        </Field>
      </div>

      <div className={styles.stayNote} aria-live="polite" data-testid="stay-note">
        {nights !== null && nights >= 1 ? (
          <p className={styles.nights}>
            <CalendarDays aria-hidden="true" />
            <span>
              {formatNights(nights)}: {formatDateRange(stay.checkIn, stay.checkOut)}
            </span>
          </p>
        ) : null}
        {nights !== null && nights < 1 && !checkOutError ? (
          <p className={clsx(styles.nights, styles.nightsProblem)}>
            <CircleAlert aria-hidden="true" />
            <span>{CHECK_OUT_ORDER_MESSAGE}</span>
          </p>
        ) : null}
        {freeVillas !== null ? (
          <Notice title="From our calendar" data-testid="availability-hint">
            <p>
              {freeVillas === 0
                ? 'Our calendar shows no villa free for all of these nights at the moment. You can still send your enquiry, and we will tell you what is possible.'
                : `Our calendar shows ${freeVillas} ${freeVillas === 1 ? 'villa' : 'villas'} free for all of these nights at the moment.`}{' '}
              This is information, not a promise: it can change before we reply, and we confirm
              availability ourselves.
            </p>
          </Notice>
        ) : null}
      </div>
    </>
  );
}
