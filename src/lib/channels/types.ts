// Provider-independent shapes for booking channels.
//
// Phase 1 connects to nothing. These types are the boundary a Phase 2
// integration is written against, so that adding Airbnb or MakeMyTrip means
// writing one adapter and not touching the booking code or the schema.
// docs/PHASE2_OTA_GUIDE.md walks through it.
//
// Nothing in this folder performs a network request.

import type { DateOnly, DateRange } from './date-only';

export type { DateOnly, DateRange };

/** `app.channels.code`. */
export const CHANNEL_CODES = [
  'direct_website',
  'phone',
  'whatsapp',
  'walk_in',
  'airbnb',
  'makemytrip',
  'other',
] as const;
export type ChannelCode = (typeof CHANNEL_CODES)[number];

/** The channels that are online travel agencies (`kind = 'ota'`). */
export const OTA_CHANNEL_CODES = ['airbnb', 'makemytrip'] as const;
export type OtaChannelCode = (typeof OTA_CHANNEL_CODES)[number];

export function isChannelCode(value: unknown): value is ChannelCode {
  return typeof value === 'string' && (CHANNEL_CODES as readonly string[]).includes(value);
}

export function isOtaChannelCode(value: unknown): value is OtaChannelCode {
  return typeof value === 'string' && (OTA_CHANNEL_CODES as readonly string[]).includes(value);
}

/**
 * One row of `app.channel_listings`, as an adapter needs it: which listing on
 * the channel, and which room type or unit of ours it stands for.
 */
export interface ListingRef {
  /** `channel_listings.id`. */
  listingId: string;
  channelCode: ChannelCode;
  propertyId: string;
  roomTypeId: string;
  /** Set when the listing is one particular villa; null when it sells the room type. */
  unitId: string | null;
  externalListingId: string | null;
  externalRoomId: string | null;
  calendarImportUrl: string | null;
  calendarExportToken: string | null;
}

/** How the channel currently describes a booking. */
export type ExternalReservationStatus = 'pending' | 'confirmed' | 'cancelled';

export interface ExternalGuest {
  fullName: string;
  email: string | null;
  phone: string | null;
  country: string | null;
}

/**
 * A booking as a channel reports it, already translated out of the channel's
 * own format by its adapter. `raw` is the channel's record as received; it is
 * stored unchanged in `reservations.external_payload`.
 */
export interface ExternalReservation {
  channelCode: ChannelCode;
  /** The channel's own identifier for the booking; `reservations.external_reference`. */
  externalReference: string;
  status: ExternalReservationStatus;
  checkIn: DateOnly;
  /** Departure day, exclusive. */
  checkOut: DateOnly;
  adults: number;
  children: number;
  /** How many units (villas) the booking takes. */
  unitCount: number;
  guest: ExternalGuest;
  externalListingId: string | null;
  externalRoomId: string | null;
  /** Total in minor units (paise) when the channel states one. */
  totalMinor: number | null;
  currency: string | null;
  /** When the channel last changed the booking, if it says. */
  updatedAt: Date | null;
  raw: unknown;
}

/** How many units are free to sell on each night of a range, for one unit or one room type. */
export interface AvailabilityUpdate {
  target: { kind: 'unit'; unitId: string } | { kind: 'room_type'; roomTypeId: string };
  /** First night. */
  startsOn: DateOnly;
  /** Exclusive. */
  endsOn: DateOnly;
  /** Units free on every night of the range: 0 or 1 for a unit target. */
  available: number;
}

/** Nights a channel says are taken, without a reservation behind them. */
export interface ExternalBlock {
  /** The channel's identifier for the block (a calendar event UID, for example). */
  externalReference: string;
  startsOn: DateOnly;
  /** Exclusive. */
  endsOn: DateOnly;
  summary: string | null;
}

/** What an adapter can do. A capability that is false has no method behind it. */
export interface ChannelCapabilities {
  pullReservations: boolean;
  pushAvailability: boolean;
  pullBlockedDates: boolean;
}

export interface PushAvailabilityResult {
  accepted: number;
  rejected: { update: AvailabilityUpdate; reason: string }[];
}

/**
 * What a channel integration implements. Each method is optional and each takes
 * the listing it acts on. A calendar-feed integration implements
 * `pullBlockedDates` only; an API integration implements all three.
 *
 * Adapters translate and transport. They do not write to the database: the sync
 * service that calls them decides what an inbound record means (see
 * reconcile.ts) and records what happened (see sync-log.ts).
 */
export interface ChannelAdapter {
  readonly channelCode: OtaChannelCode;
  readonly capabilities: ChannelCapabilities;
  pullReservations?(
    listing: ListingRef,
    options: { changedSince: Date | null },
  ): Promise<ExternalReservation[]>;
  pushAvailability?(
    listing: ListingRef,
    updates: AvailabilityUpdate[],
  ): Promise<PushAvailabilityResult>;
  pullBlockedDates?(listing: ListingRef, range: DateRange): Promise<ExternalBlock[]>;
}
