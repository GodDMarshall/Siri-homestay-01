import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { listChannelStatuses } from '@/lib/channels/registry';
import {
  addSyncEvent,
  finishSyncRun,
  getSyncRun,
  listSyncEvents,
  listSyncRuns,
  startSyncRun,
} from '@/lib/channels/sync-log';
import { closeDb, resetData } from './helpers';

beforeEach(resetData);
afterAll(async () => {
  await resetData();
  await closeDb();
});

async function channelRows() {
  return db()<{ code: string; kind: string; connection_status: string; updated_at: Date }[]>`
    select code, kind, connection_status, updated_at from app.channels order by code
  `;
}

describe('sync log', () => {
  it('opens a run for a channel, as running, with a start time', async () => {
    const before = Date.now();
    const run = await startSyncRun(db(), {
      channelCode: 'airbnb',
      direction: 'inbound',
      scope: 'availability',
      trigger: 'manual',
      details: { note: 'test', when: new Date('2027-03-01T00:00:00Z') },
    });

    expect(run).toMatchObject({
      listingId: null,
      direction: 'inbound',
      scope: 'availability',
      status: 'running',
      trigger: 'manual',
      finishedAt: null,
      itemsSeen: 0,
      itemsChanged: 0,
      errorMessage: null,
      details: { note: 'test', when: '2027-03-01T00:00:00.000Z' },
    });
    expect(run.startedAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const [channel] = await db()<
      { code: string }[]
    >`select code from app.channels where id = ${run.channelId}`;
    expect(channel?.code).toBe('airbnb');
    expect(await getSyncRun(run.id)).toEqual(run);
  });

  it('refuses a channel that does not exist', async () => {
    await expect(
      startSyncRun(db(), {
        channelCode: 'booking_com',
        direction: 'inbound',
        scope: 'reservations',
        trigger: 'schedule',
      }),
    ).rejects.toThrow(/no channel with the code "booking_com"/);
    expect(await listSyncRuns()).toEqual([]);
  });

  it('records events in order, with their payloads', async () => {
    const run = await startSyncRun(db(), {
      channelCode: 'makemytrip',
      direction: 'inbound',
      scope: 'reservations',
      trigger: 'webhook',
    });
    const reservationId = '9a8b7c6d-2222-4333-8444-555566667777';

    const created = await addSyncEvent(db(), run.id, {
      action: 'created',
      entityType: 'reservation',
      entityId: reservationId,
      externalId: 'NH7412589630',
      message: 'New booking from the channel for 2027-03-12 to 2027-03-15.',
      payload: { guest: 'Test Guest', nights: 3 },
    });
    await addSyncEvent(db(), run.id, {
      action: 'conflict',
      externalId: 'NH0000000001',
      message: 'Only 0 are free here on those nights.',
    });
    await addSyncEvent(db(), run.id, { action: 'skipped' });

    expect(created).toMatchObject({
      syncRunId: run.id,
      action: 'created',
      entityType: 'reservation',
      entityId: reservationId,
      externalId: 'NH7412589630',
      payload: { guest: 'Test Guest', nights: 3 },
    });
    const events = await listSyncEvents(run.id);
    expect(events.map((event) => event.action)).toEqual(['created', 'conflict', 'skipped']);
    expect(events[2]).toMatchObject({
      entityType: null,
      entityId: null,
      externalId: null,
      message: null,
      payload: null,
    });
    expect(await listSyncEvents('not-an-id')).toEqual([]);
  });

  it('closes a run with its outcome, once', async () => {
    const run = await startSyncRun(db(), {
      channelCode: 'airbnb',
      direction: 'outbound',
      scope: 'availability',
      trigger: 'schedule',
      details: { queued: 3 },
    });

    const finished = await finishSyncRun(db(), run.id, {
      status: 'succeeded',
      itemsSeen: 12,
      itemsChanged: 3,
    });
    expect(finished).toMatchObject({
      id: run.id,
      status: 'succeeded',
      itemsSeen: 12,
      itemsChanged: 3,
      errorMessage: null,
      details: { queued: 3 },
    });
    expect(finished.finishedAt?.getTime()).toBeGreaterThanOrEqual(
      finished.startedAt?.getTime() ?? Infinity,
    );

    // A second close does not rewrite the first.
    const again = await finishSyncRun(db(), run.id, {
      status: 'failed',
      errorMessage: 'late failure',
    });
    expect(again).toMatchObject({ status: 'succeeded', itemsSeen: 12, errorMessage: null });
    await expect(
      finishSyncRun(db(), '00000000-0000-4000-8000-000000000000', { status: 'failed' }),
    ).rejects.toThrow(/does not exist/);
    await expect(finishSyncRun(db(), 'not-an-id', { status: 'failed' })).rejects.toThrow(
      /does not exist/,
    );
  });

  it('records a failure with its reason, shortened if it is huge', async () => {
    const run = await startSyncRun(db(), {
      channelCode: 'airbnb',
      direction: 'inbound',
      scope: 'availability',
      trigger: 'manual',
    });
    const failed = await finishSyncRun(db(), run.id, {
      status: 'failed',
      errorMessage: `The feed could not be read. ${'x'.repeat(5000)}`,
      details: { step: 'parse' },
    });
    expect(failed).toMatchObject({
      status: 'failed',
      itemsSeen: 0,
      itemsChanged: 0,
      details: { step: 'parse' },
    });
    expect(failed.errorMessage).toHaveLength(2000);
    expect(failed.errorMessage?.startsWith('The feed could not be read.')).toBe(true);
  });

  it('an event written inside a transaction is rolled back with it; one on the pool is kept', async () => {
    const run = await startSyncRun(db(), {
      channelCode: 'airbnb',
      direction: 'inbound',
      scope: 'reservations',
      trigger: 'manual',
    });
    await expect(
      db().begin(async (tx) => {
        await addSyncEvent(tx, run.id, { action: 'created', message: 'inside the transaction' });
        throw new Error('the reservation could not be written');
      }),
    ).rejects.toThrow();
    await addSyncEvent(db(), run.id, {
      action: 'error',
      message: 'the reservation could not be written',
    });

    expect((await listSyncEvents(run.id)).map((event) => event.message)).toEqual([
      'the reservation could not be written',
    ]);
  });

  it('lists runs newest first, for all channels or one, and deleting a run deletes its events', async () => {
    const first = await startSyncRun(db(), {
      channelCode: 'airbnb',
      direction: 'inbound',
      scope: 'availability',
      trigger: 'manual',
    });
    const second = await startSyncRun(db(), {
      channelCode: 'makemytrip',
      direction: 'inbound',
      scope: 'reservations',
      trigger: 'manual',
    });
    await db()`update app.sync_runs set created_at = now() - interval '1 hour' where id = ${first.id}`;
    await addSyncEvent(db(), first.id, { action: 'skipped' });

    expect((await listSyncRuns()).map((run) => run.id)).toEqual([second.id, first.id]);
    expect((await listSyncRuns({ channelCode: 'airbnb' })).map((run) => run.id)).toEqual([
      first.id,
    ]);
    expect((await listSyncRuns({ limit: 1 })).map((run) => run.id)).toEqual([second.id]);

    await db()`delete from app.sync_runs where id = ${first.id}`;
    expect(await listSyncEvents(first.id)).toEqual([]);
    expect(await getSyncRun(first.id)).toBeNull();
  });

  it('logging a run never changes a channel: Airbnb and MakeMyTrip stay not connected', async () => {
    const before = await channelRows();
    const run = await startSyncRun(db(), {
      channelCode: 'airbnb',
      direction: 'inbound',
      scope: 'availability',
      trigger: 'manual',
    });
    await addSyncEvent(db(), run.id, { action: 'created' });
    await finishSyncRun(db(), run.id, { status: 'succeeded', itemsSeen: 1, itemsChanged: 1 });

    expect(await channelRows()).toEqual(before);
    const otas = before.filter((channel) => channel.kind === 'ota');
    expect(otas.map((channel) => [channel.code, channel.connection_status])).toEqual([
      ['airbnb', 'not_connected'],
      ['makemytrip', 'not_connected'],
    ]);
  });
});

describe('listChannelStatuses', () => {
  it('lists the seven channels with a plain status, and both travel agencies as "Not connected"', async () => {
    const statuses = await listChannelStatuses();
    expect(statuses.map((status) => [status.code, status.kind, status.statusLabel])).toEqual([
      ['direct_website', 'direct', 'No connection needed'],
      ['other', 'offline', 'No connection needed'],
      ['phone', 'offline', 'No connection needed'],
      ['walk_in', 'offline', 'No connection needed'],
      ['whatsapp', 'offline', 'No connection needed'],
      ['airbnb', 'ota', 'Not connected'],
      ['makemytrip', 'ota', 'Not connected'],
    ]);
    for (const status of statuses) {
      expect(status.listingCount).toBe(0);
      expect(status.isActive).toBe(true);
      expect(JSON.stringify(status)).not.toMatch(/"connected"|Connected/);
    }
  });

  it('counts reference listings, and a listing does not make a channel connected', async () => {
    const [property] = await db()<{ id: string; room_type_id: string }[]>`
      select p.id, t.id as room_type_id from app.properties p join app.room_types t on t.property_id = p.id limit 1
    `;
    if (!property) throw new Error('Base data is missing.');
    await db()`
      insert into app.channel_listings (channel_id, property_id, room_type_id, external_listing_id, external_listing_url, mapping_status)
      select c.id, ${property.id}::uuid, ${property.room_type_id}::uuid, 'L-1', 'https://www.example.com/listing/1', 'mapped'
        from app.channels c where c.code = 'makemytrip'
    `;
    const statuses = await listChannelStatuses();
    expect(statuses.find((status) => status.code === 'makemytrip')).toMatchObject({
      listingCount: 1,
      connection: 'not_connected',
      statusLabel: 'Not connected',
    });
    expect(statuses.find((status) => status.code === 'airbnb')).toMatchObject({
      listingCount: 0,
      statusLabel: 'Not connected',
    });
  });
});
