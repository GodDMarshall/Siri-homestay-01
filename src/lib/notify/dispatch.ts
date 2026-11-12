import 'server-only';
import { db } from '@/lib/db';
import { getMailer, type Mailer, type MailerState } from './email';
import { markNotificationFailed, markNotificationSent } from './outbox';
import { htmlFromText } from './templates';

// Sends what is waiting in app.notification_outbox.
//
// It is run after a response has gone out (`after(() => dispatchPendingNotifications())`),
// so it must never throw and never take long:
//   * email not configured: every pending message is marked
//     skipped_not_configured and nothing else happens;
//   * a send fails: the error and the attempt are recorded and the message stays
//     pending for a later run, up to MAX_ATTEMPTS, after which it is `failed`;
//   * the mail server refuses the recipient outright: `failed` at once.
//
// There is no scheduler. A message that is still pending is tried again the
// next time anything calls this function (the next enquiry, or "Send pending
// now" in the dashboard), once its waiting time has passed.

/** Attempts per message before it is marked `failed`. */
export const MAX_ATTEMPTS = 5;
/** A message is tried again no sooner than this many minutes after its last attempt, times the attempts made. */
const RETRY_WAIT_MINUTES = 2;
/** A message that could not be sent for this long is given up on rather than sent stale. */
const EXPIRE_AFTER_HOURS = 72;
const DEFAULT_BATCH = 20;

export interface DispatchSummary {
  /** False when email is not set up. */
  configured: boolean;
  sent: number;
  /** Failed this time and left pending for another attempt. */
  retryLater: number;
  /** Given up on: refused by the mail server, out of attempts, or too old. */
  failed: number;
  /** Marked skipped_not_configured. */
  skipped: number;
  /** Set when the run itself broke (the database could not be reached, for example). */
  error: string | null;
}

export interface DispatchOptions {
  /** How many messages to try in this run. 20 when left out. */
  limit?: number;
  /** For tests: the mailer to use instead of the configured one. */
  mailer?: MailerState;
}

interface ClaimedRow {
  id: string;
  recipient: string;
  subject: string;
  body_text: string;
  attempts: number;
  created_at: Date;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return typeof error === 'string' ? error : 'Unknown error.';
}

/** True when the mail server itself said this recipient will never be accepted. */
function isPermanentRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? error.code : undefined;
  const responseCode = 'responseCode' in error ? error.responseCode : undefined;
  return (
    code === 'EENVELOPE' &&
    typeof responseCode === 'number' &&
    responseCode >= 500 &&
    responseCode < 600
  );
}

async function skipAll(): Promise<number> {
  const result = await db()`
    update app.notification_outbox
       set status = 'skipped_not_configured'
     where status = 'pending'
  `;
  return result.count;
}

async function expireStale(): Promise<number> {
  const result = await db()`
    update app.notification_outbox
       set status = 'failed',
           last_error = ${`Not sent within ${EXPIRE_AFTER_HOURS} hours of being queued.`}
     where status = 'pending'
       and created_at < now() - make_interval(hours => ${EXPIRE_AFTER_HOURS})
  `;
  return result.count;
}

/**
 * Takes a batch of due messages and counts the attempt in the same statement.
 * Rows another run has just taken are skipped (locked, or attempted a moment
 * ago), so two runs at once do not send the same message twice.
 */
async function claim(limit: number): Promise<ClaimedRow[]> {
  const rows = await db()<ClaimedRow[]>`
    update app.notification_outbox o
       set attempts = o.attempts + 1
     where o.id in (
             select p.id
               from app.notification_outbox p
              where p.status = 'pending'
                and p.recipient is not null
                and p.attempts < ${MAX_ATTEMPTS}
                and (p.attempts = 0
                     or p.updated_at <= now() - make_interval(mins => p.attempts * ${RETRY_WAIT_MINUTES}))
              order by p.created_at, p.id
              limit ${limit}
                for update skip locked
           )
    returning o.id, o.recipient, o.subject, o.body_text, o.attempts, o.created_at
  `;
  // UPDATE ... RETURNING gives the rows in no particular order: oldest first.
  return [...rows].sort(
    (a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id),
  );
}

async function sendOne(mailer: Mailer, row: ClaimedRow, summary: DispatchSummary): Promise<void> {
  try {
    await mailer.send({
      to: row.recipient,
      subject: row.subject,
      text: row.body_text,
      html: htmlFromText(row.body_text, row.subject),
    });
  } catch (error) {
    const giveUp = isPermanentRefusal(error) || row.attempts >= MAX_ATTEMPTS;
    await markNotificationFailed(row.id, describeError(error), { giveUp });
    if (giveUp) summary.failed += 1;
    else summary.retryLater += 1;
    return;
  }
  await markNotificationSent(row.id);
  summary.sent += 1;
}

/**
 * Sends the pending messages that are due. Never throws: a problem with the
 * run itself is returned in `error` and logged for the server's operator.
 */
export async function dispatchPendingNotifications(
  options: DispatchOptions = {},
): Promise<DispatchSummary> {
  const summary: DispatchSummary = {
    configured: false,
    sent: 0,
    retryLater: 0,
    failed: 0,
    skipped: 0,
    error: null,
  };
  let mailer: Mailer | null = null;
  try {
    const state = options.mailer ?? getMailer();
    if (!state.configured) {
      summary.skipped = await skipAll();
      return summary;
    }
    summary.configured = true;
    mailer = state.mailer;
    summary.failed += await expireStale();
    const limit = Math.min(Math.max(1, Math.trunc(options.limit ?? DEFAULT_BATCH)), 100);
    for (const row of await claim(limit)) {
      await sendOne(mailer, row, summary);
    }
  } catch (error) {
    summary.error = describeError(error);
    console.error('Notification dispatch stopped early:', summary.error);
  } finally {
    try {
      mailer?.close();
    } catch {
      // Closing an already closed connection is not worth reporting.
    }
  }
  return summary;
}
