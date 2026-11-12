import 'server-only';
import { getRoomJourney } from '@/content/rooms';
import type { Actor } from '@/lib/audit';
import {
  createEnquiryInTx,
  generateReference,
  isBookingError,
  withTransaction,
  type EnquiryDetail,
  type Tx,
} from '@/lib/booking';
import { queueEnquiryNotifications } from '@/lib/notify/queue';
import { mapBookingErrors } from './form-state';
import type { EnquiryInput } from './schema';
import type { EnquiryFieldErrors } from './values';
import { inspectSubmission, type TokenOptions } from './spam-guard';
import { takeEnquirySlot, type EnquirySlot, type ThrottleScope } from './throttle';

// Takes an enquiry that has passed the form's schema and does the work: the two
// robot checks, the rate limits, and one transaction that saves the enquiry, its
// guest and its audit entries together with the two notices in the outbox.
//
// A plain function: it knows nothing about Next.js, so the database tests call
// it directly. The server action in ./actions.ts is a thin wrapper around it.

/** The website's visitor, as the audit log names them. */
export const PUBLIC_ACTOR: Actor = { kind: 'public', label: 'Website visitor' };

/** A form that passed the schema, with the two values the robot checks read. */
export interface EnquirySubmission extends EnquiryInput {
  /** Content of the field no person sees. */
  honeypot: string;
  /** The signed token issued when the form was first shown. */
  formToken: string;
}

/** What is known about the request. Never the address itself: only its salted hash. */
export interface RequestFacts {
  ipHash: string | null;
  userAgent: string | null;
}

export type SubmitOutcome =
  /** Saved. The notices are in the outbox, waiting to be sent after the response. */
  | { status: 'sent'; reference: string; enquiryId: string; noticesQueued: number }
  /**
   * A robot. Nothing was saved or counted. The caller answers exactly as for
   * `sent`; the reference is a decoy that belongs to no enquiry.
   */
  | { status: 'discarded'; reference: string }
  /** The page had gone stale. Nothing was saved; the visitor sends the form again. */
  | { status: 'ask_again' }
  /** The property's settings do not allow this stay. Nothing was saved. */
  | { status: 'invalid'; fieldErrors: EnquiryFieldErrors; formErrors: string[] }
  /** A rate limit was reached. Nothing was saved. */
  | { status: 'limited'; scope: ThrottleScope; retryAfterSeconds: number }
  /** The database did not answer, or failed. Nothing was saved. */
  | { status: 'unavailable' };

export type SubmitOptions = TokenOptions;

// One line for the server's log. Never the visitor's details: the name of the
// error and what the database or the runtime said about it.
function reportFault(what: string, error: unknown): void {
  const detail =
    error instanceof Error
      ? [error.name, (error as { code?: unknown }).code, error.message]
          .filter((part) => typeof part === 'string' && part !== '')
          .join(': ')
      : 'unknown error';
  console.error(`Enquiry form: ${what}.`, detail);
}

/**
 * Queues the owner's notice and the guest's acknowledgement inside the
 * enquiry's transaction. A failure here must never cost the enquiry, so it runs
 * in a savepoint: whatever it wrote is undone, the enquiry stays, and the
 * dashboard still shows it.
 */
async function queueNotices(tx: Tx, enquiry: EnquiryDetail): Promise<number> {
  try {
    return await tx.savepoint(async (sp) => {
      const queued = await queueEnquiryNotifications(sp, {
        enquiryId: enquiry.id,
        reference: enquiry.reference,
        guestName: enquiry.guest.fullName,
        guestEmail: enquiry.guest.email,
        guestPhone: enquiry.guest.phone,
        checkIn: enquiry.checkIn,
        checkOut: enquiry.checkOut,
        adults: enquiry.adults,
        children: enquiry.children,
        unitsRequested: enquiry.unitsRequested,
        // The owner's notice names the room in words, not by its slug.
        preferredRoom: enquiry.preferredRoom
          ? (getRoomJourney(enquiry.preferredRoom)?.title ?? enquiry.preferredRoom)
          : null,
        message: enquiry.message,
      });
      return queued.length;
    });
  } catch (error) {
    reportFault(`the notices for ${enquiry.reference} could not be queued`, error);
    return 0;
  }
}

async function releaseQuietly(slot: Extract<EnquirySlot, { allowed: true }>): Promise<void> {
  try {
    await slot.release();
  } catch {
    // The database is not answering: the caller is about to say so.
  }
}

/**
 * Handles one enquiry from the website.
 *
 * @param submission the form after `parseEnquiryForm`, plus the honeypot and token values
 * @param facts      the salted address hash and the user agent of the request
 */
export async function submitEnquiry(
  submission: EnquirySubmission,
  facts: RequestFacts,
  options: SubmitOptions = {},
): Promise<SubmitOutcome> {
  const now = options.now ?? new Date();

  let verdict: ReturnType<typeof inspectSubmission>;
  try {
    verdict = inspectSubmission(submission, { ...options, now });
  } catch (error) {
    // Only a missing SESSION_SECRET in production gets here.
    reportFault('the form token could not be checked', error);
    return { status: 'unavailable' };
  }
  if (verdict === 'discard') {
    return { status: 'discarded', reference: generateReference('enquiry') };
  }
  if (verdict === 'ask_again') return { status: 'ask_again' };

  let slot: EnquirySlot;
  try {
    slot = await takeEnquirySlot(facts.ipHash, now);
  } catch (error) {
    reportFault('the rate limit could not be read', error);
    return { status: 'unavailable' };
  }
  if (!slot.allowed) {
    return { status: 'limited', scope: slot.scope, retryAfterSeconds: slot.retryAfterSeconds };
  }

  try {
    // Only database writes inside: the booking core may run this again after a deadlock.
    const saved = await withTransaction(async (tx) => {
      const enquiry = await createEnquiryInTx(
        tx,
        {
          guest: {
            fullName: submission.fullName,
            phone: submission.phone,
            email: submission.email,
          },
          checkIn: submission.checkIn,
          checkOut: submission.checkOut,
          adults: submission.adults,
          children: submission.children,
          unitsRequested: submission.villas,
          preferredRoom: submission.room,
          message: submission.message,
          consent: submission.consent,
          userAgent: facts.userAgent,
        },
        PUBLIC_ACTOR,
        facts.ipHash,
      );
      const noticesQueued = await queueNotices(tx, enquiry);
      return { enquiry, noticesQueued };
    });
    return {
      status: 'sent',
      reference: saved.enquiry.reference,
      enquiryId: saved.enquiry.id,
      noticesQueued: saved.noticesQueued,
    };
  } catch (error) {
    // Nothing was saved, so the visitor's allowance is given back.
    await releaseQuietly(slot);
    if (isBookingError(error) && error.kind === 'validation') {
      return { status: 'invalid', ...mapBookingErrors(error.fieldErrors, error.formErrors) };
    }
    reportFault('the enquiry could not be saved', error);
    return { status: 'unavailable' };
  }
}
