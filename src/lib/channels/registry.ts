import 'server-only';
import { db } from '@/lib/db';
import type { ChannelAdapter, OtaChannelCode } from './types';

// Which channels have an integration.
//
// Phase 1 has none. Airbnb and MakeMyTrip are rows in app.channels marked
// `not_connected`, and this registry is empty, so getAdapter() answers null for
// both and every caller shows "Not connected". Nothing in this file, or
// anywhere else in Phase 1, writes app.channels.connection_status.
//
// A Phase 2 integration adds its adapter to ADAPTERS below, in code review, and
// nowhere else: there is deliberately no function that registers one at run
// time. docs/PHASE2_OTA_GUIDE.md has the full list of steps.

const ADAPTERS: Readonly<Partial<Record<OtaChannelCode, ChannelAdapter>>> = Object.freeze({});

/** The integration for a channel, or null when there is none (always, in Phase 1). */
export function getAdapter(channelCode: string): ChannelAdapter | null {
  if (!Object.hasOwn(ADAPTERS, channelCode)) return null;
  return ADAPTERS[channelCode as OtaChannelCode] ?? null;
}

export type ChannelKind = 'direct' | 'offline' | 'ota';

/** What the dashboard may say about a channel's connection. Phase 1 has no "connected". */
export type ChannelConnection = 'not_applicable' | 'not_connected';

export interface ChannelStatus {
  id: string;
  code: string;
  name: string;
  kind: ChannelKind;
  /** Whether the owner can choose it as the source of a reservation entered by hand. */
  isActive: boolean;
  connection: ChannelConnection;
  /** The words to show: "Not connected" for an online travel agency. */
  statusLabel: string;
  /** One sentence saying what that means for the owner. */
  statusNote: string;
  /** Reference listings recorded for the channel in app.channel_listings. */
  listingCount: number;
}

interface ChannelRow {
  id: string;
  code: string;
  name: string;
  kind: ChannelKind;
  is_active: boolean;
  listing_count: number;
}

/**
 * The status to show for one channel. It is decided by the channel's kind, not
 * by the stored connection_status: Phase 1 has no integration, so an online
 * travel agency is "Not connected" whatever a row says. Phase 2 extends this
 * function when it adds the first adapter.
 */
export function describeChannel(channel: {
  kind: ChannelKind;
}): Pick<ChannelStatus, 'connection' | 'statusLabel' | 'statusNote'> {
  if (channel.kind !== 'ota') {
    return {
      connection: 'not_applicable',
      statusLabel: 'No connection needed',
      statusNote:
        channel.kind === 'direct'
          ? 'Enquiries arrive from this website.'
          : 'Bookings from this source are entered by hand.',
    };
  }
  return {
    connection: 'not_connected',
    statusLabel: 'Not connected',
    statusNote:
      'Nothing is sent to or read from this channel. Bookings made there are entered by hand, and its calendar must be kept up to date there.',
  };
}

/** Every channel with the status the dashboard shows, in a fixed order. */
export async function listChannelStatuses(): Promise<ChannelStatus[]> {
  const sql = db();
  const rows = await sql<ChannelRow[]>`
    select c.id,
           c.code,
           c.name,
           c.kind,
           c.is_active,
           (select count(*)::int from app.channel_listings l where l.channel_id = c.id)
             as listing_count
      from app.channels c
     order by case c.kind when 'direct' then 1 when 'offline' then 2 else 3 end, c.name
  `;
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    kind: row.kind,
    isActive: row.is_active,
    listingCount: row.listing_count,
    ...describeChannel(row),
  }));
}
