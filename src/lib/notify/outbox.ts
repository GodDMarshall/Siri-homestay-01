import 'server-only';
import type postgres from 'postgres';
import { db } from '@/lib/db';
import { ownerNotifyEmail } from '@/lib/env';

// app.notification_outbox: every message the site decided to send, whether or
// not email is configured. A message is written here first, in the same
// transaction as the enquiry or reservation it is about, and sent afterwards by
// ./dispatch. The dashboard reads this table to show what was sent, what
// failed and what was skipped.

export type Queryable = postgres.Sql | postgres.TransactionSql;

export type NotificationKind =
  | 'enquiry_received_owner'
  | 'enquiry_ack_guest'
  | 'reservation_confirmed_guest'
  | 'reservation_cancelled_guest';

export type NotificationStatus = 'pending' | 'sent' | 'failed' | 'skipped_not_configured';

export type RelatedType = 'enquiry' | 'reservation';

export interface OutboxMessage {
  id: string;
  kind: NotificationKind;
  recipient: string | null;
  subject: string;
  bodyText: string;
  relatedType: string | null;
  relatedId: string | null;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewNotification {
  kind: NotificationKind;
  /**
   * Who it is for. Null or blank when there is no address to send to (no owner
   * address is configured yet): the message is then recorded as
   * `skipped_not_configured`, so the dashboard still shows that it was due.
   */
  recipient: string | null;
  subject: string;
  bodyText: string;
  relatedType?: RelatedType | null;
  relatedId?: string | null;
}

interface OutboxRow {
  id: string;
  kind: NotificationKind;
  recipient: string | null;
  subject: string;
  body_text: string;
  related_type: string | null;
  related_id: string | null;
  status: NotificationStatus;
  attempts: number;
  last_error: string | null;
  sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SUBJECT_LENGTH = 200;
const MAX_ERROR_LENGTH = 1000;
/** One address, no display name, no line breaks: nothing that could add a header or a second recipient. */
const ADDRESS = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;

export const NO_RECIPIENT_NOTE = 'There was no email address to send this to.';

function toMessage(row: OutboxRow): OutboxMessage {
  return {
    id: row.id,
    kind: row.kind,
    recipient: row.recipient,
    subject: row.subject,
    bodyText: row.body_text,
    relatedType: row.related_type,
    relatedId: row.related_id,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function columns(sql: Queryable) {
  return sql`
    id, kind, recipient, subject, body_text, related_type, related_id, status, attempts,
    last_error, sent_at, created_at, updated_at
  `;
}

/** True for a single plain email address that is safe to hand to the mail server. */
export function isDeliverableAddress(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.length <= 254 && ADDRESS.test(value);
}

/**
 * Queues a message. Pass the transaction that creates the enquiry or
 * reservation (`tx`), so that the message exists only if that record does; pass
 * `db()` when there is no transaction.
 *
 * Nothing is sent here: call `dispatchPendingNotifications()` afterwards
 * (after the response, with Next's `after()`).
 */
export async function enqueueNotification(
  sql: Queryable,
  input: NewNotification,
): Promise<OutboxMessage> {
  const subject = input.subject.replace(/\s+/g, ' ').trim().slice(0, MAX_SUBJECT_LENGTH);
  if (subject === '' || input.bodyText.trim() === '') {
    throw new Error('A notification needs a subject and a body.');
  }
  if (input.relatedId && !UUID.test(input.relatedId)) {
    throw new Error('A notification must refer to its record by id.');
  }
  const recipient = input.recipient?.trim() || null;
  if (recipient && !isDeliverableAddress(recipient)) {
    throw new Error('A notification must be addressed to one plain email address.');
  }

  const rows = await sql<OutboxRow[]>`
    insert into app.notification_outbox
      (kind, recipient, subject, body_text, related_type, related_id, status, last_error)
    values (
      ${input.kind},
      ${recipient},
      ${subject},
      ${input.bodyText},
      ${input.relatedType ?? null},
      ${input.relatedId ?? null},
      ${recipient ? 'pending' : 'skipped_not_configured'},
      ${recipient ? null : NO_RECIPIENT_NOTE}
    )
    returning ${columns(sql)}
  `;
  const row = rows[0];
  if (!row) throw new Error('The notification was not queued.');
  return toMessage(row);
}

/**
 * Where messages for the owner go: the address set in the dashboard
 * (properties.notify_email), else OWNER_NOTIFY_EMAIL, else null.
 */
export async function ownerRecipient(sql: Queryable = db()): Promise<string | null> {
  const rows = await sql<{ notify_email: string | null }[]>`
    select notify_email from app.properties order by created_at limit 1
  `;
  const fromDashboard = rows[0]?.notify_email?.trim();
  if (isDeliverableAddress(fromDashboard)) return fromDashboard;
  const fromEnvironment = ownerNotifyEmail()?.trim();
  return isDeliverableAddress(fromEnvironment) ? fromEnvironment : null;
}

export interface OutboxFilter {
  status?: NotificationStatus;
  relatedType?: RelatedType;
  relatedId?: string;
  /** At most 200; 50 when left out. */
  limit?: number;
  /** For paging: only messages created before this moment. */
  before?: Date;
}

/** Messages, newest first. */
export async function listNotifications(filter: OutboxFilter = {}): Promise<OutboxMessage[]> {
  if (filter.relatedId !== undefined && !UUID.test(filter.relatedId)) return [];
  const sql = db();
  const limit = Math.min(Math.max(1, Math.trunc(filter.limit ?? 50)), 200);
  const status = filter.status ?? null;
  const relatedType = filter.relatedType ?? null;
  const relatedId = filter.relatedId ?? null;
  const before = filter.before ?? null;
  const rows = await sql<OutboxRow[]>`
    select ${columns(sql)}
      from app.notification_outbox
     where (${status}::app.notification_status is null
            or status = ${status}::app.notification_status)
       and (${relatedType}::text is null or related_type = ${relatedType}::text)
       and (${relatedId}::uuid is null or related_id = ${relatedId}::uuid)
       and (${before}::timestamptz is null or created_at < ${before}::timestamptz)
     order by created_at desc, id
     limit ${limit}
  `;
  return rows.map(toMessage);
}

export async function getNotification(id: string): Promise<OutboxMessage | null> {
  if (!UUID.test(id)) return null;
  const sql = db();
  const rows = await sql<OutboxRow[]>`
    select ${columns(sql)} from app.notification_outbox where id = ${id}
  `;
  const row = rows[0];
  return row ? toMessage(row) : null;
}

/** How many messages are in each state, for the dashboard's summary line. */
export async function countNotifications(): Promise<Record<NotificationStatus, number>> {
  const sql = db();
  const rows = await sql<{ status: NotificationStatus; total: number }[]>`
    select status, count(*)::int as total from app.notification_outbox group by status
  `;
  const counts: Record<NotificationStatus, number> = {
    pending: 0,
    sent: 0,
    failed: 0,
    skipped_not_configured: 0,
  };
  for (const row of rows) counts[row.status] = row.total;
  return counts;
}

/** Marks a message as handed to the mail server. */
export async function markNotificationSent(id: string, sql: Queryable = db()): Promise<void> {
  await sql`
    update app.notification_outbox
       set status = 'sent', sent_at = now(), last_error = null
     where id = ${id}
  `;
}

/**
 * Records a failed attempt. With `giveUp` the message becomes `failed` and is
 * not tried again; without it the message stays `pending` for a later attempt.
 */
export async function markNotificationFailed(
  id: string,
  error: string,
  options: { giveUp: boolean },
  sql: Queryable = db(),
): Promise<void> {
  const lastError =
    error.replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_LENGTH) || 'Unknown error.';
  await sql`
    update app.notification_outbox
       set status = ${options.giveUp ? 'failed' : 'pending'}, last_error = ${lastError}
     where id = ${id}
  `;
}

/**
 * Puts a failed or skipped message back in the queue (the dashboard's "try
 * again"). Returns false when the message does not exist, was already sent, or
 * has no address to go to.
 */
export async function requeueNotification(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const sql = db();
  const result = await sql`
    update app.notification_outbox
       set status = 'pending', attempts = 0, last_error = null
     where id = ${id}
       and status in ('failed', 'skipped_not_configured')
       and recipient is not null
  `;
  return result.count === 1;
}
