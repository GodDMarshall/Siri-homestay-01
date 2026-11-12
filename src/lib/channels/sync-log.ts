import 'server-only';
import type postgres from 'postgres';
import { db } from '@/lib/db';

// The record of every exchange with a channel: app.sync_runs (one row per
// attempt) and app.sync_events (what the attempt did, record by record).
//
// Phase 1 exchanges nothing, so nothing calls the write functions outside the
// tests. They exist so that a Phase 2 integration records its work from its
// first run, and so that the dashboard has one place to read from.
//
// The write functions take `sql` first: pass the connection pool (`db()`) for a
// record that must survive whatever happens next, or a transaction to commit an
// event together with the change it describes. Nothing here changes
// app.channels: a channel's connection status is not set by logging a run.

export type Queryable = postgres.Sql | postgres.TransactionSql;

export type SyncDirection = 'inbound' | 'outbound';
export type SyncScope = 'availability' | 'reservations' | 'rates' | 'content';
export type SyncRunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'skipped';
export type SyncTrigger = 'manual' | 'schedule' | 'webhook';
export type SyncEventAction =
  'created' | 'updated' | 'cancelled' | 'skipped' | 'conflict' | 'error';

export interface SyncRun {
  id: string;
  channelId: string;
  listingId: string | null;
  direction: SyncDirection;
  scope: SyncScope;
  status: SyncRunStatus;
  trigger: SyncTrigger;
  startedAt: Date | null;
  finishedAt: Date | null;
  itemsSeen: number;
  itemsChanged: number;
  errorMessage: string | null;
  details: unknown;
  createdAt: Date;
}

export interface SyncEvent {
  id: string;
  syncRunId: string;
  entityType: string | null;
  entityId: string | null;
  externalId: string | null;
  action: SyncEventAction;
  message: string | null;
  payload: unknown;
  createdAt: Date;
}

interface RunRow {
  id: string;
  channel_id: string;
  listing_id: string | null;
  direction: SyncDirection;
  scope: SyncScope;
  status: SyncRunStatus;
  trigger: SyncTrigger;
  started_at: Date | null;
  finished_at: Date | null;
  items_seen: number;
  items_changed: number;
  error_message: string | null;
  details: unknown;
  created_at: Date;
}

interface EventRow {
  id: string;
  sync_run_id: string;
  entity_type: string | null;
  entity_id: string | null;
  external_id: string | null;
  action: SyncEventAction;
  message: string | null;
  payload: unknown;
  created_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ERROR_LENGTH = 2000;

function toRun(row: RunRow): SyncRun {
  return {
    id: row.id,
    channelId: row.channel_id,
    listingId: row.listing_id,
    direction: row.direction,
    scope: row.scope,
    status: row.status,
    trigger: row.trigger,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    itemsSeen: row.items_seen,
    itemsChanged: row.items_changed,
    errorMessage: row.error_message,
    details: row.details,
    createdAt: row.created_at,
  };
}

function toEvent(row: EventRow): SyncEvent {
  return {
    id: row.id,
    syncRunId: row.sync_run_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    externalId: row.external_id,
    action: row.action,
    message: row.message,
    payload: row.payload,
    createdAt: row.created_at,
  };
}

function toJsonb(sql: Queryable, value: unknown) {
  if (value === undefined || value === null) return null;
  // Through JSON text first: only what jsonb can hold survives (dates become
  // ISO strings, undefined fields disappear).
  const text: string | undefined = JSON.stringify(value);
  if (text === undefined) return null;
  return sql.json(JSON.parse(text) as postgres.JSONValue);
}

function runColumns(sql: Queryable) {
  return sql`
    id, channel_id, listing_id, direction, scope, status, trigger, started_at, finished_at,
    items_seen, items_changed, error_message, details, created_at
  `;
}

export interface NewSyncRun {
  /** `app.channels.code`, for example `airbnb`. */
  channelCode: string;
  /** `app.channel_listings.id`; leave out for a run that covers the whole channel. */
  listingId?: string | null;
  direction: SyncDirection;
  scope: SyncScope;
  trigger: SyncTrigger;
  details?: unknown;
}

/** Opens a run with status `running` and `started_at` set to now. */
export async function startSyncRun(sql: Queryable, input: NewSyncRun): Promise<SyncRun> {
  const rows = await sql<RunRow[]>`
    insert into app.sync_runs
      (channel_id, listing_id, direction, scope, status, trigger, started_at, details)
    select c.id,
           ${input.listingId ?? null}::uuid,
           ${input.direction}::app.sync_direction,
           ${input.scope}::app.sync_scope,
           'running',
           ${input.trigger}::app.sync_trigger,
           now(),
           ${toJsonb(sql, input.details)}::jsonb
      from app.channels c
     where c.code = ${input.channelCode}
    returning ${runColumns(sql)}
  `;
  const row = rows[0];
  if (!row) {
    throw new Error(`Sync log: there is no channel with the code "${input.channelCode}".`);
  }
  return toRun(row);
}

export interface NewSyncEvent {
  action: SyncEventAction;
  /** Local table the event concerns: `reservation`, `stay_allocation`. */
  entityType?: string | null;
  /** Id of the local row, when there is one. */
  entityId?: string | null;
  /** The channel's identifier for the record. */
  externalId?: string | null;
  /** What happened, in words (a reconcile decision's `explanation`, for example). */
  message?: string | null;
  /** The record as received or sent. */
  payload?: unknown;
}

/**
 * Adds one event to a run. Events are written once and never edited.
 *
 * The table has no sequence column and its timestamps have millisecond
 * precision, so two events written one after the other could share a
 * timestamp. Each event is therefore stamped at least one millisecond after the
 * run's latest event: reading a run back by created_at gives the order in which
 * its events were written.
 */
export async function addSyncEvent(
  sql: Queryable,
  syncRunId: string,
  event: NewSyncEvent,
): Promise<SyncEvent> {
  const rows = await sql<EventRow[]>`
    insert into app.sync_events
      (sync_run_id, entity_type, entity_id, external_id, action, message, payload, created_at)
    values (
      ${syncRunId},
      ${event.entityType ?? null},
      ${event.entityId ?? null},
      ${event.externalId ?? null},
      ${event.action},
      ${event.message ?? null},
      ${toJsonb(sql, event.payload)},
      greatest(
        clock_timestamp(),
        (select max(e.created_at) + interval '1 millisecond'
           from app.sync_events e
          where e.sync_run_id = ${syncRunId})
      )
    )
    returning id, sync_run_id, entity_type, entity_id, external_id, action, message, payload,
              created_at
  `;
  const row = rows[0];
  if (!row) throw new Error('Sync log: the event was not written.');
  return toEvent(row);
}

export interface SyncRunOutcome {
  status: 'succeeded' | 'failed' | 'skipped';
  itemsSeen?: number;
  itemsChanged?: number;
  /** Why it failed or was skipped. */
  errorMessage?: string | null;
  /** Replaces the run's details when given. */
  details?: unknown;
}

/**
 * Closes a run: sets its final status, the counts and `finished_at`. A run that
 * is already closed is left as it is and returned unchanged.
 */
export async function finishSyncRun(
  sql: Queryable,
  syncRunId: string,
  outcome: SyncRunOutcome,
): Promise<SyncRun> {
  if (!UUID.test(syncRunId)) throw new Error('Sync log: that run does not exist.');
  const details = outcome.details === undefined ? null : toJsonb(sql, outcome.details);
  const errorMessage = outcome.errorMessage
    ? outcome.errorMessage.slice(0, MAX_ERROR_LENGTH)
    : null;
  const updated = await sql<RunRow[]>`
    update app.sync_runs
       set status = ${outcome.status},
           finished_at = now(),
           items_seen = ${outcome.itemsSeen ?? 0},
           items_changed = ${outcome.itemsChanged ?? 0},
           error_message = ${errorMessage},
           details = coalesce(${details}::jsonb, details)
     where id = ${syncRunId}
       and status in ('queued', 'running')
    returning ${runColumns(sql)}
  `;
  const row = updated[0];
  if (row) return toRun(row);

  const existing = await getSyncRun(syncRunId, sql);
  if (!existing) throw new Error('Sync log: that run does not exist.');
  return existing;
}

export async function getSyncRun(
  syncRunId: string,
  sql: Queryable = db(),
): Promise<SyncRun | null> {
  if (!UUID.test(syncRunId)) return null;
  const rows = await sql<RunRow[]>`
    select ${runColumns(sql)} from app.sync_runs where id = ${syncRunId}
  `;
  const row = rows[0];
  return row ? toRun(row) : null;
}

/** Runs, newest first. For the dashboard's channel page. */
export async function listSyncRuns(
  filter: { channelCode?: string; limit?: number } = {},
): Promise<SyncRun[]> {
  const sql = db();
  const limit = Math.min(Math.max(1, Math.trunc(filter.limit ?? 50)), 200);
  const channelCode = filter.channelCode ?? null;
  const rows = await sql<RunRow[]>`
    select r.id, r.channel_id, r.listing_id, r.direction, r.scope, r.status, r.trigger,
           r.started_at, r.finished_at, r.items_seen, r.items_changed, r.error_message,
           r.details, r.created_at
      from app.sync_runs r
      join app.channels c on c.id = r.channel_id
     where ${channelCode}::text is null or c.code = ${channelCode}::text
     order by r.created_at desc, r.id
     limit ${limit}
  `;
  return rows.map(toRun);
}

/** The events of one run, in the order they were written. */
export async function listSyncEvents(syncRunId: string): Promise<SyncEvent[]> {
  if (!UUID.test(syncRunId)) return [];
  const sql = db();
  const rows = await sql<EventRow[]>`
    select id, sync_run_id, entity_type, entity_id, external_id, action, message, payload,
           created_at
      from app.sync_events
     where sync_run_id = ${syncRunId}
     order by created_at, id
  `;
  return rows.map(toEvent);
}
