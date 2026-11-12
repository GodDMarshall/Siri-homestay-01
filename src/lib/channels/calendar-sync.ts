// Calendar-feed synchronisation: the interface a Phase 2 service implements,
// and the pure mapping between our allocations and date-only calendar events.
//
// Phase 1 implements the mapping only. Nothing here fetches a feed, serves one
// or writes to the database, and there is no implementation of
// CalendarSyncService.

import { isDateOnly, type DateOnly } from './date-only';
import type { IcalEvent } from './ical';
import type { ChannelCode, ListingRef } from './types';

/** An active row of app.stay_allocations, as much of it as the mapping needs. */
export interface AllocationForCalendar {
  id: string;
  unitId: string;
  kind: 'reservation' | 'block' | 'external_hold';
  startsOn: DateOnly;
  /** Exclusive. */
  endsOn: DateOnly;
  /** `stay_allocations.external_reference`: set on external holds. */
  externalReference: string | null;
}

/** An external hold to write: a stay_allocations row with `kind = 'external_hold'`. */
export interface HoldDraft {
  unitId: string;
  startsOn: DateOnly;
  /** Exclusive. */
  endsOn: DateOnly;
  /** Built by `holdReference`: names the channel, the listing and the remote event. */
  externalReference: string;
}

export interface CalendarImportResult {
  eventsSeen: number;
  holdsCreated: number;
  holdsChanged: number;
  holdsReleased: number;
  /** Events that could not be placed because the unit already holds those nights. */
  conflicts: { externalReference: string; startsOn: DateOnly; endsOn: DateOnly; reason: string }[];
}

/**
 * What a calendar-feed integration provides. Not implemented in Phase 1.
 *
 * `importCalendar` reads the channel's feed for one listing and brings the
 * unit's external holds in line with it. `exportCalendar` returns our own feed
 * for the listing as iCalendar text.
 */
export interface CalendarSyncService {
  importCalendar(listing: ListingRef, options: { today: DateOnly }): Promise<CalendarImportResult>;
  exportCalendar(listing: ListingRef, options: { today: DateOnly; now: Date }): Promise<string>;
}

// `stay_allocations.external_reference` is the only column that says where an
// external hold came from, so the reference carries all three parts:
//   <channel code>:<channel_listings.id>:<UID of the remote event>
// The UID comes last because it may itself contain colons.

export function holdReference(channelCode: ChannelCode, listingId: string, uid: string): string {
  return `${channelCode}:${listingId}:${uid}`;
}

export function parseHoldReference(
  reference: string | null,
): { channelCode: string; listingId: string; uid: string } | null {
  if (!reference) return null;
  const first = reference.indexOf(':');
  const second = first < 0 ? -1 : reference.indexOf(':', first + 1);
  if (first <= 0 || second < 0 || second === first + 1 || second === reference.length - 1) {
    return null;
  }
  return {
    channelCode: reference.slice(0, first),
    listingId: reference.slice(first + 1, second),
    uid: reference.slice(second + 1),
  };
}

export interface ExportOptions {
  /** Makes UIDs globally unique: the site's host name, for example `sirihomestay.in`. */
  uidDomain: string;
  /** Allocations that end on or before this day are left out. */
  today: DateOnly;
  /**
   * The listing the feed is for. Holds that were imported from this same
   * listing are left out, so a channel is never told about its own bookings.
   */
  forListingId?: string;
  /** The event title. It never names a guest: the feed is read by third parties. */
  summary?: string;
}

/**
 * Outbound: the nights we hold, as calendar events. One event per allocation,
 * with a UID that stays the same for as long as the allocation exists. Sorted
 * by start date, so the same allocations always give the same feed.
 */
export function allocationsToCalendarEvents(
  allocations: AllocationForCalendar[],
  options: ExportOptions,
): IcalEvent[] {
  const summary = options.summary ?? 'Not available';
  return allocations
    .filter((allocation) => allocation.endsOn > options.today)
    .filter((allocation) => {
      if (allocation.kind !== 'external_hold' || !options.forListingId) return true;
      return parseHoldReference(allocation.externalReference)?.listingId !== options.forListingId;
    })
    .map((allocation): IcalEvent => ({
      uid: `${allocation.id}@${options.uidDomain}`,
      startsOn: allocation.startsOn,
      endsOn: allocation.endsOn,
      summary,
      description: null,
      status: 'CONFIRMED',
    }))
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.uid.localeCompare(b.uid));
}

export interface ImportOptions {
  channelCode: ChannelCode;
  listingId: string;
  /** The unit the listing stands for. */
  unitId: string;
  /** Events that end on or before this day are ignored. */
  today: DateOnly;
  /**
   * The domain our own feed uses in its UIDs. Events carrying it are our own
   * allocations coming back from the channel and are ignored.
   */
  ownUidDomain?: string;
}

/**
 * Inbound: remote calendar events as external holds for one unit. Cancelled
 * events, events in the past, our own events echoed back and events without
 * usable dates produce no hold. When a UID appears twice, the last one wins.
 */
export function calendarEventsToHolds(events: IcalEvent[], options: ImportOptions): HoldDraft[] {
  const byReference = new Map<string, HoldDraft>();
  for (const event of events) {
    if (event.status === 'CANCELLED') continue;
    if (!isDateOnly(event.startsOn) || !isDateOnly(event.endsOn)) continue;
    if (event.endsOn <= event.startsOn || event.endsOn <= options.today) continue;
    if (options.ownUidDomain && event.uid.endsWith(`@${options.ownUidDomain}`)) continue;
    const externalReference = holdReference(options.channelCode, options.listingId, event.uid);
    byReference.set(externalReference, {
      unitId: options.unitId,
      startsOn: event.startsOn,
      endsOn: event.endsOn,
      externalReference,
    });
  }
  return [...byReference.values()].sort(
    (a, b) =>
      a.startsOn.localeCompare(b.startsOn) ||
      a.externalReference.localeCompare(b.externalReference),
  );
}

export interface HoldSyncPlan {
  /** Events that have no hold yet. */
  create: HoldDraft[];
  /** Holds whose dates changed on the channel. */
  change: { allocationId: string; from: { startsOn: DateOnly; endsOn: DateOnly }; to: HoldDraft }[];
  /** Holds whose event is no longer in the feed: release them (`is_active = false`). */
  release: AllocationForCalendar[];
  /** Holds that already match the feed. */
  unchanged: AllocationForCalendar[];
}

/**
 * Compares the external holds a listing has now with the holds its feed asks
 * for, and says what to write. Pass only this listing's active external holds
 * as `existing`. Pure: applying the plan (and meeting the overlap constraint
 * when a new hold collides with a reservation) is the caller's job.
 */
export function planHoldSync(existing: AllocationForCalendar[], wanted: HoldDraft[]): HoldSyncPlan {
  const plan: HoldSyncPlan = { create: [], change: [], release: [], unchanged: [] };
  const wantedByReference = new Map(wanted.map((draft) => [draft.externalReference, draft]));
  const seen = new Set<string>();

  for (const allocation of existing) {
    const reference = allocation.externalReference;
    const draft = reference ? wantedByReference.get(reference) : undefined;
    if (!reference || !draft || seen.has(reference)) {
      plan.release.push(allocation);
      continue;
    }
    seen.add(reference);
    const sameNights =
      allocation.unitId === draft.unitId &&
      allocation.startsOn === draft.startsOn &&
      allocation.endsOn === draft.endsOn;
    if (sameNights) {
      plan.unchanged.push(allocation);
    } else {
      plan.change.push({
        allocationId: allocation.id,
        from: { startsOn: allocation.startsOn, endsOn: allocation.endsOn },
        to: draft,
      });
    }
  }
  for (const draft of wanted) {
    if (!seen.has(draft.externalReference)) plan.create.push(draft);
  }
  return plan;
}
