import 'server-only';
import { getProperty } from '@/lib/booking';
import {
  availabilityProvider,
  unitsFreeThroughout,
  type AvailabilityProvider,
} from '@/lib/channels/availability-provider';
import { addDays, compareDates, isValidDate, nightsBetween, todayInTimeZone } from '@/lib/dates';
import { takeHintSlot } from './throttle';

// The optional availability hint of the enquiry form (docs/ARCHITECTURE.md, rule 2).
//
// The public site says nothing about free or full dates unless the owner has
// switched on `properties.public_availability`. While it is off, which is the
// default, this function answers "off" and reads nothing else. When it is on, it
// answers with one number: how many villas nothing holds on any night of the
// stay, read from real allocations through the availability provider. No names,
// no dates of other stays, no reasons.
//
// The number is information for the visitor, never a promise: an enquiry holds
// no nights, and a villa that is free now can be taken before the owner replies.

export type AvailabilityHint =
  /** The owner has not switched the hint on. Nothing about bookings was read. */
  | { status: 'off' }
  /** Villas free for every night of the stay, as the calendar stands now. */
  | { status: 'ok'; freeVillas: number }
  /** The dates are not a stay an enquiry could ask for. */
  | { status: 'invalid' }
  /** Too many questions from this connection, or for the whole site. */
  | { status: 'limited'; retryAfterSeconds: number }
  /** The database did not answer. */
  | { status: 'unavailable' };

export interface HintOptions {
  /** For tests: where availability is read from. Defaults to the site's provider. */
  provider?: AvailabilityProvider;
  /** For tests. Defaults to the current time. */
  now?: Date;
}

export async function availabilityHint(
  stay: { checkIn: unknown; checkOut: unknown },
  facts: { ipHash: string | null },
  options: HintOptions = {},
): Promise<AvailabilityHint> {
  const { checkIn, checkOut } = stay;
  if (!isValidDate(checkIn) || !isValidDate(checkOut) || compareDates(checkOut, checkIn) <= 0) {
    return { status: 'invalid' };
  }
  const now = options.now ?? new Date();

  try {
    const property = await getProperty();
    if (!property.publicAvailability) return { status: 'off' };

    // The same window an enquiry may ask for: nothing is answered about the
    // past, about dates beyond the booking window, or about a stay too long to send.
    const today = todayInTimeZone(property.timezone, now);
    const latestCheckIn = addDays(today, property.bookingWindowDays);
    if (
      compareDates(checkIn, today) < 0 ||
      compareDates(checkIn, latestCheckIn) > 0 ||
      nightsBetween(checkIn, checkOut) > property.maxNights
    ) {
      return { status: 'invalid' };
    }

    const slot = await takeHintSlot(facts.ipHash, now);
    if (!slot.allowed) {
      return { status: 'limited', retryAfterSeconds: slot.retryAfterSeconds };
    }

    const provider = options.provider ?? availabilityProvider();
    const units = await provider.unitAvailability({
      range: { startsOn: checkIn, endsOn: checkOut },
      propertyId: property.id,
    });
    return { status: 'ok', freeVillas: unitsFreeThroughout(units) };
  } catch (error) {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
    console.error('Availability hint: the calendar could not be read.', detail);
    return { status: 'unavailable' };
  }
}
