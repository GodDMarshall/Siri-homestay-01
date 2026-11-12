// Domain types of the booking core. They mirror the tables of schema `app`
// (docs/DATABASE.md) with camelCase names. Pure: safe to import anywhere.
//
// Conventions:
//   * Stay dates are 'YYYY-MM-DD' strings; the end of every range is exclusive.
//   * Timestamps are Date objects.
//   * Money is an integer in minor units (paise) next to a currency code.

import type { CalendarDate } from '@/lib/dates';

// ---------------------------------------------------------------------------
// Enumerations (the same values, in the same order, as the database types)
// ---------------------------------------------------------------------------

export const UNIT_STATUSES = ['active', 'out_of_service'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const ENQUIRY_STATUSES = [
  'new',
  'contacted',
  'converted',
  'declined',
  'spam',
  'closed',
] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export const RESERVATION_STATUSES = [
  'tentative',
  'confirmed',
  'checked_in',
  'checked_out',
  'cancelled',
  'no_show',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const PAYMENT_STATUSES = ['not_requested', 'pending', 'paid', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ALLOCATION_KINDS = ['reservation', 'block', 'external_hold'] as const;
export type AllocationKind = (typeof ALLOCATION_KINDS)[number];

export const RATE_BASES = ['per_person_per_night', 'per_unit_per_night'] as const;
export type RateBasis = (typeof RATE_BASES)[number];

export type ChannelKind = 'direct' | 'offline' | 'ota';
export type ChannelConnectionStatus = 'not_applicable' | 'not_connected' | 'connected' | 'error';

// ---------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------

/** A half-open range of calendar days: `startsOn <= day < endsOn`. */
export interface DateRange {
  startsOn: CalendarDate;
  endsOn: CalendarDate;
}

/** One page of a list. */
export interface Page<T> {
  items: T[];
  /** Rows that match the filters, on all pages. */
  total: number;
  /** 1-based. */
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface PageRequest {
  /** 1-based; defaults to 1. */
  page?: number;
  /** Defaults to 25, at most 100. */
  pageSize?: number;
}

export interface UnitRef {
  id: string;
  code: string;
  name: string;
}

export interface ChannelRef {
  id: string;
  code: string;
  name: string;
  kind: ChannelKind;
}

/** A row of `app.channels`, for the "source" choice of a reservation. */
export interface SourceChannel extends ChannelRef {
  /** `not_applicable` unless the channel is an OTA; never `connected` in Phase 1. */
  connectionStatus: ChannelConnectionStatus;
  /** Whether it can be chosen as the source of a new reservation. Says nothing about a connection. */
  isActive: boolean;
}

export interface GuestRef {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
}

export interface ReservationRef {
  id: string;
  reference: string;
  status: ReservationStatus;
}

export interface EnquiryRef {
  id: string;
  reference: string;
  status: EnquiryStatus;
}

/** One line of `app.audit_log`, as shown beside the record it describes. */
export interface AuditTrailEntry {
  /** bigint identity, kept as text. */
  id: string;
  at: Date;
  actorAdminId: string | null;
  actorLabel: string;
  action: string;
  summary: string;
  before: unknown;
  after: unknown;
}

// ---------------------------------------------------------------------------
// Property and inventory
// ---------------------------------------------------------------------------

export interface Property {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  currency: string;
  /** `'HH:MM'`, or null while the owner has not confirmed it. */
  checkInTime: string | null;
  /** `'HH:MM'`, or null while the owner has not confirmed it. */
  checkOutTime: string | null;
  minNights: number;
  maxNights: number;
  bookingWindowDays: number;
  maxGuestsPerEnquiry: number;
  publicAvailability: boolean;
  notifyEmail: string | null;
  contactPhone: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoomType {
  id: string;
  propertyId: string;
  code: string;
  name: string;
  summary: string | null;
  baseOccupancy: number | null;
  maxOccupancy: number | null;
  isPublished: boolean;
  sortOrder: number;
  /** Units of this type, whatever their status. */
  unitCount: number;
  /** Units of this type that can take stays. */
  activeUnitCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Unit {
  id: string;
  propertyId: string;
  roomTypeId: string;
  roomTypeCode: string;
  roomTypeName: string;
  code: string;
  name: string;
  status: UnitStatus;
  sortOrder: number;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ---------------------------------------------------------------------------
// Guests
// ---------------------------------------------------------------------------

export interface Guest {
  id: string;
  fullName: string;
  /** As the guest gave it. */
  email: string | null;
  /** As the guest gave it. */
  phone: string | null;
  emailNormalised: string | null;
  phoneNormalised: string | null;
  country: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** The contact details of a guest, as typed into a form. */
export interface GuestInput {
  fullName: string;
  /** At least one of email and phone is needed. */
  email?: string | null;
  phone?: string | null;
  country?: string | null;
}

export interface GuestListItem extends Guest {
  enquiryCount: number;
  reservationCount: number;
  /** Check-in of the latest stay that was not cancelled, if any. */
  lastStayCheckIn: CalendarDate | null;
}

/** How an existing guest record is recognised (see `findOrCreateGuest`). */
export type GuestMatchPolicy = 'exact' | 'merge';

export interface FindOrCreateGuestResult {
  guest: Guest;
  /** True when a new record was written. */
  created: boolean;
  /** Which identifier matched the existing record; null when one was created. */
  matchedOn: 'phone' | 'email' | 'both' | null;
  /** Fields that were empty on the existing record and were filled in from the input. */
  filled: ('email' | 'phone' | 'country')[];
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------

export interface Enquiry {
  id: string;
  reference: string;
  propertyId: string;
  guestId: string;
  roomTypeId: string | null;
  preferredRoom: string | null;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  nights: number;
  adults: number;
  children: number;
  unitsRequested: number;
  message: string | null;
  status: EnquiryStatus;
  consentAt: Date;
  userAgent: string | null;
  handledBy: string | null;
  handledAt: Date | null;
  internalNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnquiryListItem extends Enquiry {
  guest: GuestRef;
  channel: ChannelRef;
  /** The reservation made from this enquiry, if there is one. */
  reservation: ReservationRef | null;
}

export interface EnquiryDetail extends Enquiry {
  guest: Guest;
  channel: ChannelRef;
  roomType: { id: string; code: string; name: string } | null;
  /** The reservation made from this enquiry, if there is one. */
  reservation: ReservationRef | null;
  /** Display name of the dashboard user who last changed the status. */
  handledByName: string | null;
  /** Newest first. */
  auditTrail: AuditTrailEntry[];
}

// ---------------------------------------------------------------------------
// Reservations
// ---------------------------------------------------------------------------

export interface Reservation {
  id: string;
  reference: string;
  propertyId: string;
  guestId: string;
  enquiryId: string | null;
  status: ReservationStatus;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  nights: number;
  adults: number;
  children: number;
  externalReference: string | null;
  quotedTotalMinor: number | null;
  currency: string;
  paymentStatus: PaymentStatus;
  notes: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReservationListItem extends Reservation {
  guest: GuestRef;
  channel: ChannelRef;
  /** The units of the reservation, in display order (also listed once cancelled). */
  units: UnitRef[];
}

export interface ReservationAllocation {
  id: string;
  unit: UnitRef;
  startsOn: CalendarDate;
  endsOn: CalendarDate;
  /** False once the reservation is cancelled or a no-show: the nights are released. */
  isActive: boolean;
}

export interface ReservationDetail extends Reservation {
  guest: Guest;
  channel: ChannelRef;
  units: UnitRef[];
  allocations: ReservationAllocation[];
  /** The website enquiry this stay grew out of, if any. */
  enquiry: EnquiryRef | null;
  /**
   * The source channel's own record of the booking, kept as it was received.
   * Null for a booking entered by hand; filled by a Phase 2 import.
   */
  externalPayload: unknown;
  /** Newest first. */
  auditTrail: AuditTrailEntry[];
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

export interface Block {
  id: string;
  unit: UnitRef;
  startsOn: CalendarDate;
  endsOn: CalendarDate;
  nights: number;
  reason: string;
  /** False once the block is removed: the row is kept as history. */
  isActive: boolean;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

/** What holds a unit on some nights: a reservation, an owner block or an external hold. */
export interface AllocationHolder {
  allocationId: string;
  kind: AllocationKind;
  unit: UnitRef;
  startsOn: CalendarDate;
  endsOn: CalendarDate;
  /** Set when `kind` is `reservation`. */
  reservation: (ReservationRef & { guestName: string }) | null;
  /** Set when `kind` is `block`. */
  reason: string | null;
  /** Set when `kind` is `external_hold`. */
  externalReference: string | null;
}

export interface UnitAvailability {
  unit: UnitRef & { status: UnitStatus; roomTypeId: string };
  /** True when the unit is in service and nothing holds any night of the range. */
  isFree: boolean;
  /** Everything that holds a night of the range, earliest first. */
  holders: AllocationHolder[];
}

export interface NightAvailability {
  /** The night that starts on this day. */
  date: CalendarDate;
  /** Units in service. */
  sellableUnits: number;
  /** Units held that night by a reservation, a block or an external hold. */
  takenUnits: number;
  /** Units in service that nothing holds that night. */
  freeUnits: number;
}

export type CalendarCellState = 'free' | AllocationKind;

export interface CalendarCell {
  date: CalendarDate;
  state: CalendarCellState;
  /** Index into the row's `allocations`, or null when the night is free. */
  allocationIndex: number | null;
  /**
   * True on the first night of the allocation. False on every cell when the
   * allocation began before the grid: its bar comes in from the left edge.
   */
  isStart: boolean;
  /**
   * True on the last night of the allocation. False on every cell when it runs
   * past the grid: its bar goes out through the right edge.
   */
  isEnd: boolean;
}

export interface CalendarAllocation extends AllocationHolder {
  /** The first night shown: the later of `startsOn` and the start of the grid. */
  visibleFrom: CalendarDate;
  /** Exclusive end of what is shown: the earlier of `endsOn` and the end of the grid. */
  visibleTo: CalendarDate;
}

export interface CalendarRow {
  unit: UnitRef & { status: UnitStatus; roomTypeId: string; roomTypeName: string };
  /** One cell per day of the grid, in order. */
  cells: CalendarCell[];
  /** The allocations that touch the grid, earliest first. */
  allocations: CalendarAllocation[];
}

export interface CalendarGrid {
  startsOn: CalendarDate;
  endsOn: CalendarDate;
  /** Every day of the grid, in order. */
  days: CalendarDate[];
  rows: CalendarRow[];
  /** Per day: units in service with nothing holding that night. Same order as `days`. */
  freeUnitsByDay: number[];
}

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------

export interface RatePlan {
  id: string;
  propertyId: string;
  roomTypeId: string | null;
  roomTypeName: string | null;
  name: string;
  basis: RateBasis;
  amountMinor: number;
  currency: string;
  includes: string | null;
  conditions: string | null;
  sourceNote: string | null;
  isPublished: boolean;
  validFrom: CalendarDate | null;
  /** Inclusive, unlike stay ranges. */
  validTo: CalendarDate | null;
  createdAt: Date;
  updatedAt: Date;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export interface DashboardSummary {
  /** The day the numbers are for, at the property. */
  today: CalendarDate;
  newEnquiries: number;
  /** Stays that begin today and still hold their nights. */
  arrivals: ReservationListItem[];
  /** Stays that end today. */
  departures: ReservationListItem[];
  /** Reservations marked as checked in, with their villas and guests. */
  inHouse: { reservations: number; units: number; guests: number };
  /** Tentative reservations that still need confirming, from today on. */
  tentativeReservations: number;
  /** The next 14 nights, starting tonight. */
  occupancy: NightAvailability[];
  /** Tentative and confirmed stays that begin after today, soonest first. */
  upcoming: ReservationListItem[];
}
