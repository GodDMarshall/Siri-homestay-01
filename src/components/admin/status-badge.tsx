import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  Clock,
  DoorOpen,
  FilePen,
  LogOut,
  MailCheck,
  MailWarning,
  MailX,
  MessageCircle,
  ShieldAlert,
  Sparkles,
  Unplug,
  UserX,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  BOOKING_STATUS_LABELS,
  CHANNEL_LINK_LABELS,
  ENQUIRY_STATUS_LABELS,
  NOTICE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  RATE_STATUS_LABELS,
  VILLA_STATUS_LABELS,
  type ChannelLinkStatus,
  type NoticeStatus,
  type RateStatus,
  type StatusLabel,
} from '@/lib/admin/labels';
import type {
  EnquiryStatus,
  PaymentStatus,
  ReservationStatus,
  UnitStatus,
} from '@/lib/booking/types';

// One badge per kind of status. The wording and the tone come from
// src/lib/admin/labels.ts and never vary from screen to screen; every badge
// carries an icon and its words, so it reads without colour.

const ENQUIRY_ICONS: Record<EnquiryStatus, LucideIcon> = {
  new: Sparkles,
  contacted: MessageCircle,
  converted: CircleCheck,
  declined: CircleMinus,
  spam: ShieldAlert,
  closed: CircleX,
};

const BOOKING_ICONS: Record<ReservationStatus, LucideIcon> = {
  tentative: CircleDashed,
  confirmed: CircleCheck,
  checked_in: DoorOpen,
  checked_out: LogOut,
  cancelled: Ban,
  no_show: UserX,
};

const PAYMENT_ICONS: Record<PaymentStatus, LucideIcon> = {
  not_requested: CircleMinus,
  pending: Clock,
  paid: CircleCheck,
  refunded: LogOut,
};

const NOTICE_ICONS: Record<NoticeStatus, LucideIcon> = {
  pending: Clock,
  sent: MailCheck,
  failed: MailX,
  skipped_not_configured: MailWarning,
};

const VILLA_ICONS: Record<UnitStatus, LucideIcon> = {
  active: CircleCheck,
  out_of_service: Wrench,
};

const RATE_ICONS: Record<RateStatus, LucideIcon> = {
  draft: FilePen,
  current: CircleCheck,
};

interface StatusBadgeViewProps {
  entry: StatusLabel;
  icon: LucideIcon;
  /** What kind of status it is, for screen readers: "Booking status". */
  kind: string;
  className?: string;
}

function StatusBadgeView({ entry, icon: Icon, kind, className }: StatusBadgeViewProps) {
  return (
    <Badge tone={entry.tone} className={className} title={entry.meaning}>
      <Icon aria-hidden="true" />
      <span>
        <span className="sr-only">{kind}: </span>
        {entry.label}
      </span>
    </Badge>
  );
}

interface StatusBadgeProps<Status extends string> {
  status: Status;
  className?: string;
}

/** New, Contacted, Booked, Declined, Spam, Closed. */
export function EnquiryStatusBadge({ status, className }: StatusBadgeProps<EnquiryStatus>) {
  return (
    <StatusBadgeView
      entry={ENQUIRY_STATUS_LABELS[status]}
      icon={ENQUIRY_ICONS[status]}
      kind="Enquiry status"
      className={className}
    />
  );
}

/** Tentative, Confirmed, Checked in, Checked out, Cancelled, No-show. */
export function BookingStatusBadge({ status, className }: StatusBadgeProps<ReservationStatus>) {
  return (
    <StatusBadgeView
      entry={BOOKING_STATUS_LABELS[status]}
      icon={BOOKING_ICONS[status]}
      kind="Booking status"
      className={className}
    />
  );
}

/** Not requested, Payment pending, Paid, Refunded: the owner's own note, nothing is collected. */
export function PaymentStatusBadge({ status, className }: StatusBadgeProps<PaymentStatus>) {
  return (
    <StatusBadgeView
      entry={PAYMENT_STATUS_LABELS[status]}
      icon={PAYMENT_ICONS[status]}
      kind="Payment note"
      className={className}
    />
  );
}

/** Waiting to be sent, Sent, Could not be sent, Not sent: email is not set up. */
export function NoticeStatusBadge({ status, className }: StatusBadgeProps<NoticeStatus>) {
  return (
    <StatusBadgeView
      entry={NOTICE_STATUS_LABELS[status]}
      icon={NOTICE_ICONS[status]}
      kind="Notice status"
      className={className}
    />
  );
}

/** In service, Out of service. */
export function VillaStatusBadge({ status, className }: StatusBadgeProps<UnitStatus>) {
  return (
    <StatusBadgeView
      entry={VILLA_STATUS_LABELS[status]}
      icon={VILLA_ICONS[status]}
      kind="Villa status"
      className={className}
    />
  );
}

/** Draft, Current. */
export function RateStatusBadge({ status, className }: StatusBadgeProps<RateStatus>) {
  return (
    <StatusBadgeView
      entry={RATE_STATUS_LABELS[status]}
      icon={RATE_ICONS[status]}
      kind="Rate status"
      className={className}
    />
  );
}

/**
 * Not connected, or No connection needed. There is no badge for "connected":
 * Airbnb and MakeMyTrip are not linked to this website.
 */
export function ChannelLinkBadge({ status, className }: StatusBadgeProps<ChannelLinkStatus>) {
  return (
    <StatusBadgeView
      entry={CHANNEL_LINK_LABELS[status]}
      icon={status === 'not_connected' ? Unplug : CircleMinus}
      kind="Connection"
      className={className}
    />
  );
}
