import 'server-only';
import { siteUrl } from '@/lib/env';
import {
  enqueueNotification,
  isDeliverableAddress,
  ownerRecipient,
  type OutboxMessage,
  type Queryable,
} from './outbox';
import {
  enquiryAckGuest,
  enquiryReceivedOwner,
  reservationCancelledGuest,
  reservationConfirmedGuest,
  type EnquiryOwnerMessage,
  type ReservationCancelledMessage,
  type ReservationConfirmedMessage,
} from './templates';

// One call per event: writes the right messages into the outbox, inside the
// caller's transaction. Each takes plain values, not booking types, so this
// folder does not depend on the booking code.
//
// Nothing is sent here. After the transaction commits, run
// `dispatchPendingNotifications()` (see ./dispatch).

export interface EnquiryNotification extends Omit<EnquiryOwnerMessage, 'dashboardUrl'> {
  /** `enquiries.id`. */
  enquiryId: string;
}

/**
 * A new enquiry: one message to the owner, and an acknowledgement to the guest
 * when they gave an email address. Returns what was queued.
 */
export async function queueEnquiryNotifications(
  sql: Queryable,
  enquiry: EnquiryNotification,
): Promise<OutboxMessage[]> {
  const queued: OutboxMessage[] = [];
  const forOwner = enquiryReceivedOwner({
    ...enquiry,
    dashboardUrl: `${siteUrl()}/admin/enquiries/${enquiry.enquiryId}`,
  });
  queued.push(
    await enqueueNotification(sql, {
      kind: 'enquiry_received_owner',
      // With no owner address configured this is recorded as not sent, so the
      // dashboard shows that a notice was due.
      recipient: await ownerRecipient(sql),
      subject: forOwner.subject,
      bodyText: forOwner.text,
      relatedType: 'enquiry',
      relatedId: enquiry.enquiryId,
    }),
  );

  const guestEmail = enquiry.guestEmail?.trim();
  if (isDeliverableAddress(guestEmail)) {
    const forGuest = enquiryAckGuest(enquiry);
    queued.push(
      await enqueueNotification(sql, {
        kind: 'enquiry_ack_guest',
        recipient: guestEmail,
        subject: forGuest.subject,
        bodyText: forGuest.text,
        relatedType: 'enquiry',
        relatedId: enquiry.enquiryId,
      }),
    );
  }
  return queued;
}

export interface ReservationNotification {
  /** `reservations.id`. */
  reservationId: string;
  /** The guest's address. With none there is nobody to write to and nothing is queued. */
  guestEmail: string | null;
}

/** A reservation was confirmed: tells the guest, when they have an email address. */
export async function queueReservationConfirmed(
  sql: Queryable,
  reservation: ReservationNotification & ReservationConfirmedMessage,
): Promise<OutboxMessage | null> {
  const guestEmail = reservation.guestEmail?.trim();
  if (!isDeliverableAddress(guestEmail)) return null;
  const message = reservationConfirmedGuest(reservation);
  return enqueueNotification(sql, {
    kind: 'reservation_confirmed_guest',
    recipient: guestEmail,
    subject: message.subject,
    bodyText: message.text,
    relatedType: 'reservation',
    relatedId: reservation.reservationId,
  });
}

/** A reservation was cancelled: tells the guest, when they have an email address. */
export async function queueReservationCancelled(
  sql: Queryable,
  reservation: ReservationNotification & ReservationCancelledMessage,
): Promise<OutboxMessage | null> {
  const guestEmail = reservation.guestEmail?.trim();
  if (!isDeliverableAddress(guestEmail)) return null;
  const message = reservationCancelledGuest(reservation);
  return enqueueNotification(sql, {
    kind: 'reservation_cancelled_guest',
    recipient: guestEmail,
    subject: message.subject,
    bodyText: message.text,
    relatedType: 'reservation',
    relatedId: reservation.reservationId,
  });
}
