import 'server-only';
import { db } from '@/lib/db';
import type { Db } from './sql';
import type { SourceChannel } from './types';

// Where a booking came from: the rows of app.channels, read for the "source"
// choice on a reservation form and for filters. Read-only on purpose. Nothing in
// the booking core changes a channel, and choosing "Airbnb" or "MakeMyTrip" as
// the source of a hand-entered reservation connects nothing: their
// `connectionStatus` stays `not_connected` (see src/lib/channels for the Phase 2
// boundaries).

/**
 * The source channels, direct and offline ones first, then by name.
 * Pass `activeOnly` for the choices of a form.
 */
export async function listSourceChannels(
  options: { activeOnly?: boolean } = {},
  sql: Db = db(),
): Promise<SourceChannel[]> {
  return sql<SourceChannel[]>`
    select
      c.id,
      c.code,
      c.name,
      c.kind,
      c.connection_status as "connectionStatus",
      c.is_active as "isActive"
    from app.channels c
    where true ${options.activeOnly ? sql`and c.is_active` : sql``}
    order by c.kind, c.name, c.code
  `;
}
