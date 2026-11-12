// The words the dashboard uses for every stored code. One table per kind of
// status, so a status reads the same in a list, on a record, in a filter and in
// an error message, and nobody types "checked_in" onto a screen.
//
// A tone is a hint for the eye only: the label is always shown beside it.
//
// Pure: safe to import anywhere.

import type {
  AllocationKind,
  ChannelKind,
  EnquiryStatus,
  PaymentStatus,
  RateBasis,
  ReservationStatus,
  UnitStatus,
} from '@/lib/booking/types';

/** The tones of the design system's Badge. */
export type StatusTone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'error';

export interface StatusLabel {
  /** The fixed wording shown on screen. */
  label: string;
  tone: StatusTone;
  /** One sentence saying what the status means for the owner. */
  meaning: string;
}

export const ENQUIRY_STATUS_LABELS: Readonly<Record<EnquiryStatus, StatusLabel>> = {
  new: {
    label: 'New',
    tone: 'warning',
    meaning: 'Nobody has answered this guest yet.',
  },
  contacted: {
    label: 'Contacted',
    tone: 'info',
    meaning: 'The guest has been answered. No booking has been made yet.',
  },
  converted: {
    label: 'Booked',
    tone: 'success',
    meaning: 'A booking was made from this enquiry.',
  },
  declined: {
    label: 'Declined',
    tone: 'neutral',
    meaning: 'The homestay could not take this stay.',
  },
  spam: {
    label: 'Spam',
    tone: 'error',
    meaning: 'Not a real enquiry.',
  },
  closed: {
    label: 'Closed',
    tone: 'neutral',
    meaning: 'Finished without a booking.',
  },
};

export const BOOKING_STATUS_LABELS: Readonly<Record<ReservationStatus, StatusLabel>> = {
  tentative: {
    label: 'Tentative',
    tone: 'warning',
    meaning: 'The villas are held, but the stay is not yet confirmed with the guest.',
  },
  confirmed: {
    label: 'Confirmed',
    tone: 'success',
    meaning: 'The stay is agreed with the guest and the villas are held.',
  },
  checked_in: {
    label: 'Checked in',
    tone: 'accent',
    meaning: 'The guest has arrived and is staying now.',
  },
  checked_out: {
    label: 'Checked out',
    tone: 'neutral',
    meaning: 'The stay is over.',
  },
  cancelled: {
    label: 'Cancelled',
    tone: 'error',
    meaning: 'The stay was cancelled and its nights are free again.',
  },
  no_show: {
    label: 'No-show',
    tone: 'error',
    meaning: 'The guest did not arrive and the nights were released.',
  },
};

export const PAYMENT_STATUS_LABELS: Readonly<Record<PaymentStatus, StatusLabel>> = {
  not_requested: {
    label: 'Not requested',
    tone: 'neutral',
    meaning: 'No payment has been asked for.',
  },
  pending: {
    label: 'Payment pending',
    tone: 'warning',
    meaning: 'Payment has been asked for and has not been recorded as received.',
  },
  paid: {
    label: 'Paid',
    tone: 'success',
    meaning: 'Recorded as paid.',
  },
  refunded: {
    label: 'Refunded',
    tone: 'info',
    meaning: 'Recorded as refunded.',
  },
};

/** Said wherever a payment status is shown or changed. */
export const PAYMENT_RECORD_NOTE =
  'This is a note you keep. The website does not take or check payments.';

/** The states of a notice in the outbox (`NotificationStatus` of src/lib/notify). */
export type NoticeStatus = 'pending' | 'sent' | 'failed' | 'skipped_not_configured';

export const NOTICE_STATUS_LABELS: Readonly<Record<NoticeStatus, StatusLabel>> = {
  pending: {
    label: 'Waiting to be sent',
    tone: 'warning',
    meaning: 'It will be sent on the next attempt.',
  },
  sent: {
    label: 'Sent',
    tone: 'success',
    meaning: 'Handed to the mail server.',
  },
  failed: {
    label: 'Could not be sent',
    tone: 'error',
    meaning: 'Sending was tried and given up. The reason is recorded with the notice.',
  },
  skipped_not_configured: {
    label: 'Not sent: email is not set up',
    tone: 'neutral',
    meaning: 'The notice was recorded, but the website has no email service to send it with.',
  },
};

/** The kinds of notice the website writes (`NotificationKind` of src/lib/notify). */
export type NoticeKind =
  | 'enquiry_received_owner'
  | 'enquiry_ack_guest'
  | 'reservation_confirmed_guest'
  | 'reservation_cancelled_guest';

export const NOTICE_KIND_LABELS: Readonly<Record<NoticeKind, string>> = {
  enquiry_received_owner: 'New enquiry, to the homestay',
  enquiry_ack_guest: 'Enquiry received, to the guest',
  reservation_confirmed_guest: 'Booking confirmed, to the guest',
  reservation_cancelled_guest: 'Booking cancelled, to the guest',
};

export const VILLA_STATUS_LABELS: Readonly<Record<UnitStatus, StatusLabel>> = {
  active: {
    label: 'In service',
    tone: 'success',
    meaning: 'Can take bookings and blocked dates.',
  },
  out_of_service: {
    label: 'Out of service',
    tone: 'warning',
    meaning: 'Takes no new bookings. What it already holds stays in place.',
  },
};

/** Whether a rate is a draft or one the owner has confirmed as current. */
export type RateStatus = 'draft' | 'current';

export const RATE_STATUS_LABELS: Readonly<Record<RateStatus, StatusLabel>> = {
  draft: {
    label: 'Draft',
    tone: 'neutral',
    meaning: 'Kept for reference. Not yet confirmed as the current rate.',
  },
  current: {
    label: 'Current',
    tone: 'success',
    meaning: 'Confirmed by the owner as the rate in use. It is not shown on the public website.',
  },
};

export const RATE_BASIS_LABELS: Readonly<Record<RateBasis, string>> = {
  per_person_per_night: 'Per person, per night',
  per_unit_per_night: 'Per villa, per night',
};

/**
 * What the dashboard may say about a booking channel's link. There is no
 * "connected": Airbnb and MakeMyTrip are not linked to this website.
 */
export type ChannelLinkStatus = 'not_applicable' | 'not_connected';

export const CHANNEL_LINK_LABELS: Readonly<Record<ChannelLinkStatus, StatusLabel>> = {
  not_applicable: {
    label: 'No connection needed',
    tone: 'neutral',
    meaning: 'Bookings from this source are entered by hand or arrive from this website.',
  },
  not_connected: {
    label: 'Not connected',
    tone: 'neutral',
    meaning:
      'Nothing is sent to or read from this channel. Bookings made there are entered by hand.',
  },
};

export const CHANNEL_KIND_LABELS: Readonly<Record<ChannelKind, string>> = {
  direct: 'This website',
  offline: 'Taken by the homestay',
  ota: 'Online travel agency',
};

/** What holds a villa on a night of the calendar. */
export const HOLD_KIND_LABELS: Readonly<Record<AllocationKind, string>> = {
  reservation: 'Booking',
  block: 'Blocked dates',
  external_hold: 'Held by another calendar',
};

export const ROLE_LABELS: Readonly<Record<'owner' | 'manager', string>> = {
  owner: 'Owner',
  manager: 'Manager',
};

/** The kinds of record the history names (`audit_log.entity_type`), in the dashboard's words. */
export const RECORD_KIND_LABELS: Readonly<Record<string, string>> = {
  reservation: 'Booking',
  enquiry: 'Enquiry',
  guest: 'Guest',
  unit: 'Villa',
  room_type: 'Villa type',
  block: 'Blocked dates',
  rate_plan: 'Rate',
  property: 'Homestay settings',
  admin_user: 'Dashboard user',
};

/** What happened, for each action the audit log records. */
const ACTION_LABELS: Readonly<Record<string, string>> = {
  'property.update': 'Settings changed',
  'room_type.create': 'Villa type added',
  'room_type.update': 'Villa type changed',
  'unit.create': 'Villa added',
  'unit.update': 'Villa changed',
  'unit.status': 'Villa put in or out of service',
  'guest.create': 'Guest added',
  'guest.update': 'Guest details changed',
  'enquiry.create': 'Enquiry received',
  'enquiry.status': 'Enquiry status changed',
  'enquiry.note': 'Note added to enquiry',
  'enquiry.convert': 'Enquiry turned into a booking',
  'reservation.create': 'Booking created',
  'reservation.dates': 'Booking dates changed',
  'reservation.units': 'Booking villas changed',
  'reservation.status': 'Booking status changed',
  'reservation.cancel': 'Booking cancelled',
  'reservation.reopen': 'Booking reopened',
  'reservation.payment': 'Payment note changed',
  'reservation.update': 'Booking details changed',
  'block.create': 'Dates blocked',
  'block.remove': 'Blocked dates removed',
  'rate_plan.create': 'Rate added',
  'rate_plan.update': 'Rate changed',
  'rate_plan.publish': 'Rate marked as current',
  'rate_plan.unpublish': 'Rate moved back to draft',
  'auth.login': 'Signed in',
  'auth.login_failed': 'Sign-in failed',
  'auth.lockout': 'Sign-in paused after wrong attempts',
  'auth.login_throttled': 'Sign-in attempts slowed down',
  'auth.logout': 'Signed out',
  'auth.sign_out_everywhere': 'Signed out everywhere',
  'admin_user.create': 'Dashboard user added',
  'admin_user.update': 'Dashboard user changed',
  'admin_user.password_reset': 'Password reset',
  'admin_user.password_change': 'Password changed',
  'admin_user.password_change_failed': 'Password change refused',
  'admin_user.deactivate': 'Dashboard user switched off',
  'admin_user.reactivate': 'Dashboard user switched back on',
};

/** Groups of actions for the history filter. `prefix` is what `listAuditLog` takes. */
export const HISTORY_GROUPS: ReadonlyArray<{ prefix: string; label: string }> = [
  { prefix: 'reservation.', label: 'Bookings' },
  { prefix: 'enquiry.', label: 'Enquiries' },
  { prefix: 'block.', label: 'Blocked dates' },
  { prefix: 'guest.', label: 'Guests' },
  { prefix: 'unit.', label: 'Villas' },
  { prefix: 'room_type.', label: 'Villa types' },
  { prefix: 'rate_plan.', label: 'Rates' },
  { prefix: 'property.', label: 'Settings' },
  { prefix: 'auth.', label: 'Signing in and out' },
  { prefix: 'admin_user.', label: 'Dashboard users' },
];

function sentenceFromCode(code: string): string {
  const words = code.replace(/[._]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Change';
}

/** `reservation.cancel` as "Booking cancelled". An action without an entry is spelt out in words. */
export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? sentenceFromCode(action);
}

/** `rate_plan` as "Rate". A kind without an entry is spelt out in words. */
export function recordKindLabel(entityType: string): string {
  return RECORD_KIND_LABELS[entityType] ?? sentenceFromCode(entityType);
}

/** The label of a status code from one of the tables above, in words even when the code is unknown. */
export function statusLabelOf(table: Readonly<Record<string, StatusLabel>>, code: string): string {
  return table[code]?.label ?? sentenceFromCode(code);
}
