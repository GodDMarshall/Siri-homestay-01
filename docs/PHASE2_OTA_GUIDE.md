# Phase 2: connecting Airbnb and MakeMyTrip

For the developer who adds the first real channel connection. Read `docs/ARCHITECTURE.md`
(sections 1, 6 and 7) and `docs/DATABASE.md` (sections 4, 5 and 7.11 to 7.13) first.

Contents: [1 Where Phase 1 stops](#1-where-phase-1-stops) ·
[2 Decide with the client first](#2-decide-with-the-client-first) ·
[3 What already exists](#3-what-already-exists) ·
[4 What you implement](#4-what-you-implement) · [5 Data flows](#5-data-flows) ·
[6 Where conflicts surface](#6-where-conflicts-surface) ·
[7 Gaps to close in Phase 2](#7-gaps-to-close-in-phase-2) · [8 Checklist](#8-checklist) ·
[9 Testing](#9-testing)

## 1. Where Phase 1 stops

**Nothing is connected.** Phase 1 has no code that contacts Airbnb, MakeMyTrip or any other
service, no credentials for them, no calendar feed route and no scheduled job. Specifically:

- `app.channels` has rows for `airbnb` and `makemytrip` with `kind = 'ota'` and
  `connection_status = 'not_connected'`. No Phase 1 code writes that column.
- `getAdapter('airbnb')` and `getAdapter('makemytrip')` return `null`; the registry is an empty,
  frozen object.
- The dashboard shows both channels as "Not connected" (`listChannelStatuses()`), whatever a row
  says. The public site does not mention them.
- `app.channel_listings` holds only what the owner types in as reference. `app.sync_runs` and
  `app.sync_events` are empty. No `stay_allocations` row has `kind = 'external_hold'`.
- The owner can already record a booking that came through a channel by hand: a reservation with
  that source channel and, optionally, the channel's booking reference. That is a note of where
  the booking came from, not a connection.
- Nothing in `src/lib/channels` performs a network request, and a test
  (`tests/unit/platform/registry.test.ts`) fails if that changes.

What Phase 1 does provide is the boundary: the tables, the provider-independent types, the
availability provider, an iCalendar reader and writer, the decision function for inbound bookings,
and the sync log. Phase 2 fills in the two ends (talking to the channel, and applying the result)
without changing the booking code or redesigning the schema.

**About the channels' own interfaces.** This guide does not describe how Airbnb or MakeMyTrip
expose bookings, calendars, rates or webhooks, what they call their partner programmes, or what
they require of a property this size. Those things change, and they differ by market and by listing
type. Take every such detail from the provider's **current partner or host documentation** and from
what the client's own accounts show, on the day you start. Do not build on memory, on this
project's notes or on third-party articles.

## 2. Decide with the client first

The first decision shapes everything else: **how will each channel be connected?** Two routes are
planned for in the code.

| Route              | What it means                                                                                                                | What it can give                                                                                                   | What it needs                                                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API partner access | The channel gives this system (or a channel manager acting for it) programmatic access to the property's listings            | Reservations with guest details, cancellations and changes; availability pushed out; possibly rates                | An agreement or approval from the channel, credentials, and whatever technical review the channel requires. Confirm availability and terms with the channel     |
| Calendar-feed sync | Each side publishes a calendar of the nights it holds (iCalendar text at a private address) and reads the other's on a timer | Blocked nights in both directions. No guest details, no prices, and changes arrive only when the feed is next read | A feed address from the channel for each listing, and a place in the channel's settings to enter ours. Confirm that each channel offers this for these listings |

A third possibility is a **channel manager**: a commercial service that holds the channel
connections and offers one interface to this system. To this code it is simply another adapter.

Questions to settle, in writing, before any code:

1. **Which route for which channel?** Does the client have, or can it obtain, API partner access
   to each channel? If not, does each channel offer calendar feeds for the client's listings? The
   answer may differ between Airbnb and MakeMyTrip.
2. **Who holds the accounts and the credentials**, and who may approve connecting them?
3. **How do the channels' listings map to the five villas?** `docs/source/PROPERTY_FACTS.md` notes
   (as third-party context from November 2026, to be re-checked) that MakeMyTrip listed the
   property with three room types of different sizes, while this system holds five physical
   villas under one room type. Decide, with the owner, which villas each external listing or room
   category sells. This is the work `app.channel_listings` exists for.
4. **Calendar feeds are slow.** Between two reads of a feed, both sides can sell the same night.
   Is that risk acceptable, and what does the owner do when it happens (section 6)? How often may
   each feed be read under the channel's rules?
5. **Which side is in charge of prices?** Phase 1 holds unpublished draft rates only and shows no
   prices. If rates are to be pushed, the tariff must first be confirmed and entered.
6. **What may be stored about channel guests?** A channel booking brings personal data under the
   channel's terms. Decide what is kept in `reservations.external_payload` and for how long, and
   update the privacy page.
7. **What should the owner be told, and how?** A conflict needs a person. Decide whether an email
   is wanted in addition to the dashboard (it needs a new notification kind, section 7).
8. **When may the dashboard say "Connected"?** Agree the exact condition (for example: credentials
   verified and one full sync succeeded), because Phase 1 deliberately has no way to show it.

## 3. What already exists

### 3.1 Tables and columns

All in schema `app`; `docs/DATABASE.md` has every column and constraint.

| Table and column                                                                   | What it is for                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `channels.code`, `kind`, `connection_status`, `is_active`                          | One row per source of bookings. `connection_status` values: `not_applicable`, `not_connected`, `connected`, `error`; only an `ota` row may be other than `not_applicable` (`channels_connection_matches_kind`)                                                                                    |
| `channel_listings.channel_id`, `property_id`, `room_type_id`                       | Ties one of our room types to its listing on a channel                                                                                                                                                                                                                                            |
| `channel_listings.unit_id`                                                         | Set when the listing is one particular villa; null when it sells the room type as a whole                                                                                                                                                                                                         |
| `channel_listings.external_listing_id`, `external_room_id`, `external_listing_url` | The channel's identifiers for the listing and, where it has them, for a room category; the public address of the listing                                                                                                                                                                          |
| `channel_listings.calendar_import_url`                                             | The channel's feed address for this listing (feed route). `http`/`https` only                                                                                                                                                                                                                     |
| `channel_listings.calendar_export_token`                                           | An unguessable token (32 to 128 characters, unique) to put in the address of our outgoing feed for this listing                                                                                                                                                                                   |
| `channel_listings.mapping_status`                                                  | `unmapped`, `mapped`, `paused`. Sync only listings that are `mapped`                                                                                                                                                                                                                              |
| `channel_listings.last_synced_at`                                                  | Set it when a sync of the listing completes                                                                                                                                                                                                                                                       |
| `sync_runs`                                                                        | One row per attempt: `channel_id`, `listing_id`, `direction` (`inbound`, `outbound`), `scope` (`availability`, `reservations`, `rates`, `content`), `status`, `trigger` (`manual`, `schedule`, `webhook`), `started_at`, `finished_at`, `items_seen`, `items_changed`, `error_message`, `details` |
| `sync_events`                                                                      | What a run did, record by record: `sync_run_id`, `entity_type`, `entity_id`, `external_id`, `action` (`created`, `updated`, `cancelled`, `skipped`, `conflict`, `error`), `message`, `payload`                                                                                                    |
| `reservations.source_channel_id`                                                   | Required on every reservation. A channel booking carries the channel's id from the first day                                                                                                                                                                                                      |
| `reservations.external_reference`                                                  | The channel's own booking reference. Unique together with `source_channel_id` (`reservations_channel_external_reference_key`): one local reservation per external booking, and the key to find it again                                                                                           |
| `reservations.external_payload`                                                    | The channel's record of the booking, as received (`jsonb`). Nothing writes it in Phase 1                                                                                                                                                                                                          |
| `reservations.created_by`                                                          | Null for a reservation no dashboard user entered, such as an import                                                                                                                                                                                                                               |
| `stay_allocations.kind = 'external_hold'`                                          | Nights taken on another calendar with no reservation behind them here. `reservation_id` must be null. It takes part in the overlap constraint like any other active allocation                                                                                                                    |
| `stay_allocations.external_reference`                                              | Where an external hold came from (section 7, item 1, on its format)                                                                                                                                                                                                                               |

The rule that makes all of this safe is unchanged: an active row in `app.stay_allocations` is the
only thing that holds a night, and the exclusion constraint `stay_allocations_no_overlap` refuses
a second one (SQLSTATE `23P01`). An import cannot double-book a villa however it is written; the
worst it can do is fail, and section 6 is about handling that well.

### 3.2 Code in `src/lib/channels`

| File                       | What it gives you                                                                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`                 | `ChannelCode`, `ListingRef`, `ExternalReservation`, `ExternalGuest`, `ExternalBlock`, `AvailabilityUpdate`, `ChannelCapabilities`, `PushAvailabilityResult`, and the **`ChannelAdapter`** interface  |
| `availability-provider.ts` | **`AvailabilityProvider`** and `LocalInventoryProvider`: free units per night and per unit for a range, read from `stay_allocations`. Channels read availability from here, exactly as the site does |
| `calendar-sync.ts`         | The **`CalendarSyncService`** interface (not implemented), and the pure mapping: `allocationsToCalendarEvents`, `calendarEventsToHolds`, `planHoldSync`, `holdReference`, `parseHoldReference`       |
| `ical.ts`                  | `serializeCalendar` and `parseCalendar` for all-day events (RFC 5545: folding at 75 octets, escaping, CRLF, exclusive `DTEND`). Pure                                                                 |
| `reconcile.ts`             | `reconcileExternalReservation`: given an inbound booking, the local record and the free units, returns `create`, `update`, `cancel`, `noop` or `conflict`, with a reason and a sentence. Pure        |
| `sync-log.ts`              | `startSyncRun`, `addSyncEvent`, `finishSyncRun`, and the reads the dashboard uses                                                                                                                    |
| `registry.ts`              | `getAdapter`, `listChannelStatuses`, `describeChannel`                                                                                                                                               |
| `date-only.ts`             | Calendar-date helpers used by the files above                                                                                                                                                        |

The pure files are covered by `tests/unit/platform`; the database-backed ones by
`tests/db/platform`.

## 4. What you implement

### 4.1 A `ChannelAdapter` per channel

```ts
// src/lib/channels/types.ts
export interface ChannelAdapter {
  readonly channelCode: OtaChannelCode;
  readonly capabilities: ChannelCapabilities;
  pullReservations?(
    listing: ListingRef,
    options: { changedSince: Date | null },
  ): Promise<ExternalReservation[]>;
  pushAvailability?(
    listing: ListingRef,
    updates: AvailabilityUpdate[],
  ): Promise<PushAvailabilityResult>;
  pullBlockedDates?(listing: ListingRef, range: DateRange): Promise<ExternalBlock[]>;
}
```

Each method is optional and takes the listing it acts on. Implement the ones the chosen route
supports and set `capabilities` to match:

| Route              | Implement                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API partner access | `pullReservations`, `pushAvailability`, and `pullBlockedDates` if the channel has blocks of its own                                                                             |
| Calendar feed      | `pullBlockedDates` only (fetch the feed at `listing.calendarImportUrl`, `parseCalendar`, return the events as `ExternalBlock`s). Our own feed is served by a route, section 5.4 |

An adapter **translates and transports, and nothing else**. It turns the channel's format into
`ExternalReservation` and `ExternalBlock` and our `AvailabilityUpdate` into the channel's format.
It does not read or write the database, and it does not decide what a booking means.
`ExternalReservation.raw` carries the channel's record untouched, for
`reservations.external_payload`.

Put each adapter in its own folder, for example `src/lib/channels/adapters/airbnb/`, and add it to
`ADAPTERS` in `registry.ts`. That constant is the only place an adapter is registered; there is
deliberately no function that registers one at run time.

### 4.2 The sync service

New code, for example `src/lib/channels/sync/`. It is the only part that writes. For one listing it:

1. opens a run (`startSyncRun`);
2. calls the adapter;
3. for each record decides (`reconcileExternalReservation` or `planHoldSync`) and applies the
   decision through the booking code in `src/lib/booking`, one short transaction per record;
4. writes one `sync_events` row per record (`addSyncEvent`);
5. closes the run (`finishSyncRun`) and sets `channel_listings.last_synced_at`.

For the calendar-feed route the same service is the implementation of `CalendarSyncService`.

### 4.3 The parts around it

- **Something that starts runs.** Phase 1 has no scheduler. Use what the hosting offers (a
  scheduled request to a protected route handler, or a worker process). A route that starts a sync
  must authenticate its caller.
- **A route for our outgoing feed**, if the feed route is used (section 5.4).
- **A webhook route**, if the channel pushes changes. Verify each delivery the way the provider's
  documentation specifies before trusting it, and make handling idempotent: the unique key on
  `(source_channel_id, external_reference)` already helps.
- **Credentials.** Nothing stores channel credentials in Phase 1. Read them from the environment
  through `src/lib/env.ts` (the only file that reads `process.env`), or from the hosting's secret
  store. Do not put secrets in `channel_listings` or in `sync_runs.details`.
- **The dashboard's channel page:** runs and their events, conflicts that need a decision, and the
  connection status (section 7, item 3).

## 5. Data flows

### 5.1 Inbound reservations (API route)

```
adapter.pullReservations(listing, { changedSince })
  -> for each ExternalReservation:
       local     = the reservation with (source_channel_id, external_reference), or none
       freeUnits = units free on every night of the external dates,
                   counting nights the local reservation already holds as free
       decision  = reconcileExternalReservation({ external, local, freeUnits })
       apply the decision through src/lib/booking, in one transaction
       addSyncEvent(...)
```

In code, the shape is:

```ts
import { availabilityProvider, unitsFreeThroughout } from '@/lib/channels/availability-provider';
import {
  reconcileExternalReservation,
  type LocalReservationSnapshot,
  type ReconcileDecision,
} from '@/lib/channels/reconcile';
import { addSyncEvent, finishSyncRun, startSyncRun } from '@/lib/channels/sync-log';
import type { ChannelAdapter, ExternalReservation, ListingRef } from '@/lib/channels/types';
import { db } from '@/lib/db';

const EVENT_FOR = {
  create: 'created',
  update: 'updated',
  cancel: 'cancelled',
  noop: 'skipped',
  conflict: 'conflict',
} as const;

/** The two parts that belong to the booking code. */
export interface ReservationStore {
  /** The reservation with this source channel and external reference, if there is one. */
  find(external: ExternalReservation): Promise<LocalReservationSnapshot | null>;
  /** Carries out a create, update or cancel in one transaction. Returns the reservation's id. */
  apply(decision: ReconcileDecision, external: ExternalReservation): Promise<string | null>;
}

export async function importReservations(
  adapter: ChannelAdapter,
  listing: ListingRef,
  store: ReservationStore,
  changedSince: Date | null,
): Promise<void> {
  if (!adapter.pullReservations) return;
  const run = await startSyncRun(db(), {
    channelCode: adapter.channelCode,
    listingId: listing.listingId,
    direction: 'inbound',
    scope: 'reservations',
    trigger: 'schedule',
  });
  let seen = 0;
  let changed = 0;
  try {
    for (const external of await adapter.pullReservations(listing, { changedSince })) {
      seen += 1;
      const local = await store.find(external);
      const units = await availabilityProvider().unitAvailability({
        range: { startsOn: external.checkIn, endsOn: external.checkOut },
        roomTypeId: listing.roomTypeId,
      });
      const decision = reconcileExternalReservation({
        external,
        local,
        // The nights this reservation already holds count as free for it.
        freeUnits: unitsFreeThroughout(units, { ignoreReservationId: local?.id }),
      });

      let reservationId = local?.id ?? null;
      if (
        decision.action === 'create' ||
        decision.action === 'update' ||
        decision.action === 'cancel'
      ) {
        reservationId = await store.apply(decision, external);
        changed += 1;
      }
      await addSyncEvent(db(), run.id, {
        action: EVENT_FOR[decision.action],
        entityType: 'reservation',
        entityId: reservationId,
        externalId: external.externalReference,
        message: decision.explanation,
        payload: external.raw,
      });
    }
    await finishSyncRun(db(), run.id, {
      status: 'succeeded',
      itemsSeen: seen,
      itemsChanged: changed,
    });
  } catch (error) {
    await finishSyncRun(db(), run.id, {
      status: 'failed',
      itemsSeen: seen,
      itemsChanged: changed,
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
```

A real service also catches the failure of a single `store.apply` (a `23P01`, for example), records
it as a `conflict` or `error` event and carries on with the next booking, instead of failing the
whole run.

`ReservationStore` is the part to write against `src/lib/booking`:

- **`find`** looks the reservation up by `(source_channel_id, external_reference)` and returns its
  `id`, `status`, `checkIn`, `checkOut`, `adults`, `children` and the number of units it holds.
- **`apply`** does what the decision says:

| Decision   | Do                                                                                                                                                                                                                                                    | `sync_events.action` |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `create`   | Find or create the guest; choose `unitCount` free units (the listing's unit, or units of its room type); create the reservation with the decision's `status`, the channel as source, `external_reference` and `external_payload`, and its allocations | `created`            |
| `update`   | Apply `decision.changes`. When `decision.reallocate` is true the dates or the number of units changed: change the reservation's dates first, then replace its allocations, in one transaction (`docs/DATABASE.md`, "The order to write in")           | `updated`            |
| `cancel`   | Cancel the reservation; its allocations become inactive                                                                                                                                                                                               | `cancelled`          |
| `noop`     | Nothing                                                                                                                                                                                                                                               | `skipped`            |
| `conflict` | Change nothing. The event carries `decision.explanation`; bring it to the owner (section 6)                                                                                                                                                           | `conflict`           |

`src/lib/booking` already has the writes for a reservation with a source channel and an external
reference, for changing dates and units, and for cancelling (its exports are listed in
`src/lib/booking/index.ts`). It does not yet write `external_payload`; see section 7, item 5. Go
through that code rather than writing `reservations` and `stay_allocations` yourself: it is where
the status rules, the overlap handling and the audit entries live.

The availability read in the sketch is advice, not a guarantee. Between it and the write, someone
else can take the night. The write is then refused with `23P01`; treat that exactly like a
`conflict` decision.

### 5.2 Inbound blocked nights (calendar-feed route, or channel blocks)

```
adapter.pullBlockedDates(listing, range)        (feed route: fetch + parseCalendar)
  -> calendarEventsToHolds(events, { channelCode, listingId, unitId, today, ownUidDomain })
  -> planHoldSync(existing active external holds of this listing, wanted holds)
  -> create:  insert stay_allocations (kind 'external_hold', external_reference from the draft)
     change:  move the row to the new dates
     release: set is_active = false
  -> one sync event per created, changed or released hold
```

`calendarEventsToHolds` drops cancelled events, events that are over, and our own events coming
back (pass the domain our feed uses in its UIDs as `ownUidDomain`). `parseCalendar` reports events
it could not use in `problems`: log them as `skipped` events.

A calendar listing must stand for one villa: `calendarEventsToHolds` needs a `unitId`. A listing
that sells a room type as a whole (`channel_listings.unit_id` null) cannot be synced by feed
without first deciding which villa each event takes.

Writing a hold can fail with `23P01` (the unit already holds one of those nights) or `SH001` (the
unit is out of service). Both are conflicts: section 6.

### 5.3 Outbound availability (API route)

```
after a change to stay_allocations, or on a timer
  -> availabilityProvider().nightlyAvailability / unitAvailability for the listing
  -> AvailabilityUpdate[] (unit target for a one-villa listing, room-type target otherwise)
  -> adapter.pushAvailability(listing, updates)
  -> sync run (direction 'outbound', scope 'availability') with one event per rejected update
```

Phase 1 has no hook that fires when an allocation changes. Either push on a timer (compare what
the provider says now with what was last pushed, kept in `sync_runs.details` or a table of your
own), or add a call after the booking code's transactions commit. Never push from inside a
transaction that writes allocations: those transactions queue behind one another and must stay
short (`docs/DATABASE.md`, section 4).

An out-of-service villa is never reported as free. Decide with the owner whether a `tentative`
reservation should close the night on the channels: in this system it holds the night, so by
default it does.

### 5.4 Our outgoing feed (calendar-feed route)

A route handler, for example `src/app/api/calendar/[token]/route.ts`:

1. find the listing by `calendar_export_token`; answer 404 for an unknown token or a listing that
   is not `mapped`;
2. read the active allocations of the listing's unit from today onwards;
3. `allocationsToCalendarEvents(allocations, { uidDomain, today, forListingId })`, which leaves
   out stays that are over and holds that were imported from this same listing;
4. `serializeCalendar({ prodId, name, events }, { dtstamp: new Date() })`;
5. answer with `Content-Type: text/calendar; charset=utf-8`.

The feed says "Not available" for every event and nothing else: no guest names, no reasons. The
token is the only protection of the address, so generate it with a cryptographic random source and
let the owner replace it. The route is public by design (it is outside `/admin`, so the dashboard
redirect does not touch it): rate-limit it with `src/lib/security/rate-limit.ts`.

## 6. Where conflicts surface

A conflict is any case where the two calendars disagree and a person must decide. They come from
four places:

| Where                                                                            | Example                                                                                                                                                                                          |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reconcileExternalReservation` returns `conflict` (`decision.reason` says which) | `no_free_unit`: the channel sold nights that are taken here. `cancelled_locally`: cancelled here, still active there. `changed_after_arrival`, `new_nights_unavailable`, `invalid_external`, ... |
| The database refuses a write with `23P01` (`stay_allocations_no_overlap`)        | A hold or reservation collides with one made a moment earlier                                                                                                                                    |
| The database refuses a write with `SH001`                                        | The channel booked a villa that is out of service                                                                                                                                                |
| The channel refuses an availability update (`PushAvailabilityResult.rejected`)   | The channel no longer accepts changes for a night                                                                                                                                                |

For every one of them:

1. **Change nothing automatically.** Never cancel a local reservation to make room for a channel
   booking, and never drop a channel booking silently.
2. **Write a `sync_events` row** with `action = 'conflict'`, the channel's identifier in
   `external_id`, the explanation in `message` and the channel's record in `payload`. Use the
   connection pool (`db()`), not the failed transaction, so the row survives.
3. **Show it** on the dashboard's channel page until someone has dealt with it, with the two
   records side by side. `sync_events` has no "resolved" column: add one, or a small table of
   open conflicts, in the Phase 2 migration.
4. **Tell the owner** if the client asked for that (section 2, question 7).

An overbooking that has already happened on the channel cannot be undone by this system. The
dashboard's job is to make sure the owner knows within minutes, with the guest's details at hand.

## 7. Gaps to close in Phase 2

Things Phase 1 leaves open, so that they are decided with real requirements in hand:

1. **Where an external hold came from.** `stay_allocations` has `external_reference` but no
   channel or listing column. The helpers in `calendar-sync.ts` therefore pack all three into the
   reference: `<channel code>:<channel_listings.id>:<UID of the remote event>` (`holdReference`,
   `parseHoldReference`). That works without a migration. If holds need to be queried by listing
   often, add a `channel_listing_id` column in a Phase 2 migration and keep the event UID alone in
   `external_reference`.
2. **Order of sync events.** `sync_events` has no sequence column. `addSyncEvent` stamps each
   event at least a millisecond after the run's previous one, so `listSyncEvents` returns them in
   the order written. If several processes will ever write to one run at once, add an identity
   column.
3. **Saying "Connected".** `describeChannel` and the `ChannelConnection` type know only
   `not_applicable` and `not_connected`. When the condition agreed with the client is met, the
   sync service sets `channels.connection_status` (to `connected`, or `error` after repeated
   failures), and `describeChannel` is extended to show it. Until that code exists and has run
   against a real account, no screen may say a channel is connected.
4. **Scheduling and credentials** do not exist (section 4.3).
5. **`reservations.external_payload`** is not written by `src/lib/booking` today. Add it to the
   create and update paths used by the import, or write it in the same transaction straight after.
6. **Choosing villas for a channel booking.** A channel that sells by room type gives a count of
   units, not villas. `reconcile` checks that enough are free; picking which ones is a rule to
   agree with the owner (lowest number first, or a preferred order) and then code.
7. **Room types.** There is one room type, `villa`, with occupancy not yet confirmed. If the
   channels sell categories of different sizes, the owner first has to say which villas are which,
   and `room_types`, `units.room_type_id` and `channel_listings` are then filled in to match.
8. **Rates and content.** `sync_scope` already has `rates` and `content`, and `rate_plans` exists,
   but the adapter interface has no method for either. Add them when a channel and the client need
   them.
9. **New notification kinds** (for example a conflict notice to the owner) need a value added to
   the `app.notification_kind` type in one migration and used from the next (`docs/DATABASE.md`,
   section 6), and a template in `src/lib/notify/templates.ts`.
10. **Time zone.** All stay dates are calendar days at the property (Asia/Kolkata). `parseCalendar`
    reduces a date-time to the day it is written with and does no zone conversion. If a channel
    sends instants rather than dates, convert them to the property's calendar day in the adapter.
11. **Recurring events** in a feed are not expanded: `parseCalendar` reads the first occurrence and
    reports the rest in `problems`.

## 8. Checklist

Before writing code:

- [ ] The route for each channel is agreed with the client in writing (section 2, question 1).
- [ ] The provider's current partner or host documentation has been read for that route, and its
      requirements (review, rate limits, data handling, wording) are listed.
- [ ] Accounts, credentials and the person who approves the connection are known.
- [ ] Every external listing is mapped to villas, and `channel_listings` rows are `mapped`.
- [ ] The owner has confirmed occupancy per villa and, if rates will be pushed, the tariff.
- [ ] The conflict procedure and the meaning of "Connected" are agreed.

Building:

- [ ] A migration for whatever section 7 needs (conflict state, hold origin, sequence, new
      notification kind). `docs/DATABASE.md` is updated with it.
- [ ] One adapter per channel behind `ChannelAdapter`, with `capabilities` set truthfully, and
      added to `ADAPTERS` in `registry.ts`.
- [ ] Credentials read through `src/lib/env.ts`; none in the database, the logs or `sync_runs`.
- [ ] The sync service: every run opened and closed in `sync_runs`, every record in
      `sync_events`, decisions from `reconcileExternalReservation` and `planHoldSync`, writes
      through `src/lib/booking`, one short transaction per record.
- [ ] `23P01` and `SH001` handled as conflicts, `40P01` retried.
- [ ] The trigger: schedule, webhook route (verified per the provider's documentation) or both.
- [ ] The outgoing feed route, if used: token lookup, no guest data, rate-limited.
- [ ] The dashboard: runs, events, open conflicts, and the connection status.
- [ ] `describeChannel` and the `registry` tests extended; the Phase 1 test that forbids network
      code in `src/lib/channels` narrowed to the files that must stay pure, not deleted.

Before switching it on:

- [ ] Unit tests for each adapter against recorded examples of the provider's payloads.
- [ ] Database tests for create, update, cancel, each conflict, and a race against a local booking.
- [ ] A trial against the provider's test facility or a single real listing, watched for a week.
- [ ] The privacy page says what is received from the channels and kept.
- [ ] The owner knows what a conflict looks like and what to do.

## 9. Testing

- Keep the adapter's translation pure (payload in, `ExternalReservation` out) and test it with
  recorded payloads taken from the provider's documentation or test facility. Never from memory.
- Tests do not call the channels. Give the sync service a fake `ChannelAdapter`.
- `reconcile.ts`, `ical.ts` and `calendar-sync.ts` already have decision-table and round-trip tests
  in `tests/unit/platform`: extend those tables when you add a case, rather than writing around
  them.
- For the database side, follow `tests/db/platform/availability-provider.test.ts`: a room type and
  units of the test's own, hand-inserted allocations, and assertions on what the provider returns
  afterwards.
- Run a concurrent test: an import and a dashboard booking for the same villa and nights at the
  same instant. Exactly one must win, and the other must end as a conflict event, not an error
  page.
