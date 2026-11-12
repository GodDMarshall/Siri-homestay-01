# Database reference

This file describes the database exactly as `db/migrations/0001_init.sql` creates it. It is the
reference for anyone writing queries against it now and for whoever adds the Airbnb and
MakeMyTrip integrations in Phase 2. `docs/ARCHITECTURE.md` section 6 is the contract this schema
implements; where this file is more detailed, this file is what the database actually does.

Contents: [1 At a glance](#1-at-a-glance) · [2 Conventions](#2-conventions) ·
[3 Entity overview](#3-entity-overview) · [4 How nights are held](#4-how-nights-are-held) ·
[5 Errors the application must expect](#5-errors-the-application-must-expect) ·
[6 Enumerated types](#6-enumerated-types) · [7 Tables](#7-tables) ·
[8 Triggers and functions](#8-triggers-and-functions) · [9 Base data](#9-base-data-seed) ·
[10 Using the schema from postgres.js](#10-using-the-schema-from-postgresjs) ·
[11 Writing audit entries](#11-writing-audit-entries) ·
[12 Resetting data in automated tests](#12-resetting-data-in-automated-tests) ·
[13 What the database leaves to the application](#13-what-the-database-leaves-to-the-application) ·
[14 Changing the schema](#14-changing-the-schema)

## 1. At a glance

- PostgreSQL 15 or newer. The built-in local database is PostgreSQL 17.
- One extension, `btree_gist`, needed by the overlap constraint.
- 16 tables, 17 enumerated types and 6 functions, all in schema **`app`**. No table is created in
  `public`, so a hosted PostgreSQL that exposes `public` over HTTP exposes nothing.
- The migration runner keeps its own bookkeeping in `app_meta.schema_migrations`.
- Always write the schema name in queries: `app.units`, not `units`.

| Command              | What it does                                                               |
| -------------------- | -------------------------------------------------------------------------- |
| `npm run db:start`   | Runs only the local PostgreSQL (port 54341) until you stop it              |
| `npm run db:migrate` | Applies every migration in `db/migrations` that has not been applied yet   |
| `npm run db:seed`    | Adds the base data (section 9) and prints what it added. Safe to run again |
| `npm run db:reset`   | Local database only: drops it, recreates it, migrates and seeds            |
| `npm run dev`        | Does all of the above that is needed, then starts the site                 |

`db:migrate`, `db:seed` and `npm run dev` use `DATABASE_URL` when it is set and the local database
otherwise. `db:reset` refuses any database that is not on this computer.

## 2. Conventions

| Topic           | Rule                                                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary keys    | `id uuid default gen_random_uuid()`. Two exceptions: `audit_log.id` is a `bigint` identity, `rate_limit_hits` has a three-column key                                                                                                                                                        |
| Timestamps      | `timestamptz(3)`: millisecond precision. A value read into a JavaScript `Date` and sent back compares equal to the stored value, so `updated_at` can be used as a version check and `created_at` as a paging cursor                                                                         |
| `created_at`    | `not null default now()` on every table except `rate_limit_hits` and `audit_log` (which has `at`)                                                                                                                                                                                           |
| `updated_at`    | `not null default now()`, then stamped by a trigger on every UPDATE; a value supplied by the statement is ignored. Present on every table whose rows are edited (not on `sync_events`, `rate_limit_hits`, `audit_log`)                                                                      |
| Stay dates      | `date`, a calendar day in the property's time zone. The end of every range is **exclusive**: `check_in = 1 March, check_out = 3 March` is the nights of 1 and 2 March. The same holds for `stay_allocations.starts_on` / `ends_on`. The one inclusive end date is `rate_plans.valid_to`     |
| Money           | `integer` minor units (paise) next to a three-letter ISO currency code: `600000` with `INR` is Rs 6,000. `integer` (not `bigint`) so that postgres.js returns a JavaScript number; the limit is about Rs 2.1 crore per amount                                                               |
| Codes and slugs | Lower-case. `properties.slug`, `room_types.code`, `units.code`: words joined by hyphens (`villa-3`). `channels.code`: words joined by underscores (`direct_website`)                                                                                                                        |
| References      | Upper-case, with a fixed prefix: enquiries `SH-` and reservations `SR-`, each followed by 4 to 12 capital letters and digits (`SH-7K3Q9D`, `SR-4M8T2X`). The prefix alone tells the owner which list to look in                                                                             |
| Email addresses | `admin_users.email` and `guests.email_normalised` are stored lower-case and the database refuses anything else. `guests.email` keeps the address as the guest typed it                                                                                                                      |
| IP addresses    | Never stored. `ip_hash` columns accept only a hex or base64 digest of 32 to 128 characters, so an address (dots or colons) is refused                                                                                                                                                       |
| Polymorphic ids | `audit_log.entity_id` is `text`; `sync_events.entity_id` and `notification_outbox.related_id` are `uuid`. None is a foreign key: each names a row of whichever table the neighbouring `*_type` column says                                                                                  |
| Deleting        | Every foreign key is `on delete restrict`, with two exceptions: deleting a reservation deletes its `stay_allocations`, and deleting a sync run deletes its `sync_events`. Rows that others refer to are switched off, not deleted (`admin_users.is_active`, `units.status`, `is_published`) |
| Naming          | `<table>_pkey`, `<table>_<columns>_key` (unique), `<table>_<columns>_fkey`, `<table>_<columns>_idx`, and a descriptive name for each check. Names are stable: application code may match on them                                                                                            |
| Comments        | Every table, every function and the columns whose meaning is not obvious carry a `COMMENT`. `\d+ app.reservations` in `psql` shows them                                                                                                                                                     |

## 3. Entity overview

The booking path, left to right (`──<` reads "has many"):

```
guest ──< enquiry ···(converted into)···> reservation ──< stay_allocation >── unit >── room type >── property
              │                               │                  ▲
           channel                         channel        owner block or external hold
     (source, required)              (source, required)    (an allocation with no reservation)
```

Every foreign key, reading `A → B` as "each row of A points at one row of B":

| Table                                                                                       | Points at                                                                                                                    |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `room_types`                                                                                | `properties`                                                                                                                 |
| `units`                                                                                     | `properties`, `room_types` (of the same property)                                                                            |
| `enquiries`                                                                                 | `properties`, `guests`, `channels` (source), optionally `room_types` (of the same property) and `admin_users` (`handled_by`) |
| `reservations`                                                                              | `properties`, `guests`, `channels` (source), optionally `enquiries` and `admin_users` (`created_by`)                         |
| `stay_allocations`                                                                          | `units`, optionally `reservations` (**cascade**) and `admin_users` (`created_by`)                                            |
| `rate_plans`                                                                                | `properties`, optionally `room_types` (of the same property)                                                                 |
| `channel_listings`                                                                          | `channels`, `properties`, `room_types` (of the same property), optionally `units` (of the same property)                     |
| `sync_runs`                                                                                 | `channels`, optionally `channel_listings`                                                                                    |
| `sync_events`                                                                               | `sync_runs` (**cascade**)                                                                                                    |
| `audit_log`                                                                                 | optionally `admin_users` (`actor_admin_id`)                                                                                  |
| `properties`, `guests`, `channels`, `admin_users`, `rate_limit_hits`, `notification_outbox` | nothing                                                                                                                      |

| Table                 | One line                                                                | Rows after seeding |
| --------------------- | ----------------------------------------------------------------------- | ------------------ |
| `properties`          | The homestay and its booking settings                                   | 1                  |
| `room_types`          | What is sold: a kind of accommodation                                   | 1 (`villa`)        |
| `units`               | Physical inventory: one row per villa. The calendar is drawn from these | 5                  |
| `guests`              | People who enquired or stayed                                           | 0                  |
| `channels`            | Where a booking comes from                                              | 7                  |
| `admin_users`         | People who can sign in to the dashboard                                 | 0                  |
| `enquiries`           | A request from the website. Never holds nights                          | 0                  |
| `reservations`        | A stay the owner has entered or accepted                                | 0                  |
| `stay_allocations`    | **The one source of truth for which unit is taken on which nights**     | 0                  |
| `rate_plans`          | Tariffs kept for reference and quoting                                  | 2 (unpublished)    |
| `channel_listings`    | Reference fields tying a room type or unit to its listing on a channel  | 0                  |
| `sync_runs`           | One attempt to exchange data with a channel                             | 0                  |
| `sync_events`         | What a sync run did, record by record                                   | 0                  |
| `rate_limit_hits`     | Counters behind sign-in and enquiry throttling                          | 0                  |
| `audit_log`           | Append-only record of who did what                                      | 0                  |
| `notification_outbox` | Every message the site decided to send, sent or not                     | 0                  |

## 4. How nights are held

### One table decides

A unit is taken on a night if, and only if, an **active** row in `app.stay_allocations` covers
that night for that unit. Nothing else holds nights: not a reservation row by itself, and never
an enquiry. The calendar, the availability check and any future channel export all read this one
table.

A row says: unit `unit_id` is held from `starts_on` up to, not including, `ends_on`, because of
`kind`:

| `kind`          | Means                                             | `reservation_id` | Other columns used   |
| --------------- | ------------------------------------------------- | ---------------- | -------------------- |
| `reservation`   | Nights held by a reservation, one row per unit    | required         |                      |
| `block`         | Nights closed by the owner                        | must be null     | `reason`             |
| `external_hold` | Nights taken on another calendar (Phase 2 import) | must be null     | `external_reference` |

### Overlap is impossible

```sql
constraint stay_allocations_no_overlap exclude using gist (
  unit_id with =,
  daterange(starts_on, ends_on, '[)') with &&
) where (is_active)
```

Two active rows for the same unit can never share a night. PostgreSQL checks this itself on every
INSERT and UPDATE, so no application bug and no race can produce a double booking.

- A violation raises **SQLSTATE `23P01`** (`exclusion_violation`) with
  **`constraint_name = 'stay_allocations_no_overlap'`**. The booking service catches exactly that
  pair and reports that the unit is not available. The error's `detail` names the unit id and both
  date ranges:
  `Key (unit_id, daterange(starts_on, ends_on, '[)'::text))=(<unit uuid>, [2027-03-01,2027-03-02)) conflicts with existing key (...)=(<unit uuid>, [2027-03-01,2027-03-04)).`
- **Back-to-back stays are allowed.** The range is half-open, so a stay ending on 4 March and
  another starting on 4 March do not overlap.
- **Inactive rows do not count.** A row with `is_active = false` may overlap anything.
- **Switching a row back to active is checked like a new row.** If its nights have been taken in
  the meantime the UPDATE fails with `23P01`. This is what makes a reopened reservation win its
  nights again or fail.
- **Two people saving at the same instant** cannot both succeed. Writers of active allocations
  run one after another (trigger `stay_allocations_3_serialise_writes`, a transaction-level advisory
  lock). The second waits until the first commits or rolls back and is then checked against what
  was committed, so the loser always receives `23P01`, never a deadlock error. Measured on this
  schema: 300 rounds of two simultaneous conflicting inserts on two connections gave one winner
  and one `23P01` every time; the same run without the queue had 5 of the 300 losers ended by
  PostgreSQL's deadlock detector with `40P01` instead.

Because writers queue, a transaction that writes allocations must be short. Never keep one open
across a network call.

### How `is_active` follows reservations and blocks

| What happened                                                            | `stay_allocations.is_active`                                         | Holds nights                                                |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| Reservation is `tentative`, `confirmed`, `checked_in`, `checked_out`     | `true`                                                               | yes                                                         |
| Reservation is `cancelled` or `no_show`                                  | `false`, row kept as history                                         | no                                                          |
| Cancelled reservation is reopened                                        | set back to `true`                                                   | yes, if it wins them: otherwise `23P01` and nothing changes |
| Owner blocks nights (`kind = 'block'`)                                   | `true`                                                               | yes                                                         |
| Owner lifts a block                                                      | `false`, row kept as history (deleting the row frees the nights too) | no                                                          |
| External hold (`kind = 'external_hold'`); nothing in Phase 1 creates one | `true` while it holds its nights                                     | yes                                                         |

The database does **not** derive `is_active` from `reservations.status`. The booking service
changes the status and the allocations in the same transaction (`sql.begin`). What the database
does guarantee is the part that matters for double bookings: no row can become or stay active
on nights another active row holds.

`checked_out` stays active on purpose: a finished stay still occupied those nights, and keeping
it active stops anything else from being entered over it afterwards.

### Rules the database adds around allocations

1. **Out-of-service units take no new nights (SQLSTATE `SH001`).** A write that would make a unit
   with `status = 'out_of_service'` hold nights it does not already hold is refused: a new active
   row, a row switched back to active, a row moved onto the unit, or a row whose dates grow.
   What the unit already holds is left alone: editing the reason, shortening the dates and
   releasing the row all work, and inactive rows are not checked. Putting a unit out of service
   does not cancel anything; the dashboard has to show the owner what is still booked on it.
2. **A reservation's allocations lie within its dates (SQLSTATE `SH002`).** For
   `kind = 'reservation'`, `starts_on >= reservations.check_in` and
   `ends_on <= reservations.check_out`. A shorter allocation is allowed (a guest who changes villa
   during the stay has two rows). The rule is checked from both sides:
   - writing an allocation outside the dates fails **at that statement**;
   - changing a reservation's `check_in` or `check_out` and leaving an allocation outside the
     new dates fails **at COMMIT** (a deferred constraint trigger). Inside `sql.begin` the UPDATE
     itself succeeds and the promise returned by `sql.begin` rejects with `SH002`.
3. **Kind and reservation agree (SQLSTATE `23514`, `stay_allocations_kind_matches_reservation`).**
   `reservation_id` is set exactly when `kind = 'reservation'`.
4. **`ends_on > starts_on` (SQLSTATE `23514`, `stay_allocations_dates_check`).**
5. Deleting a reservation deletes its allocations. A unit that has any allocation, active or
   not, cannot be deleted (`23503`).

### The order to write in

**Write the reservation row first, then its allocations**, in one transaction:

```ts
await sql.begin(async (tx) => {
  await tx`update app.reservations set check_in = ${checkIn}, check_out = ${checkOut}
           where id = ${reservationId}`;
  await tx`delete from app.stay_allocations where reservation_id = ${reservationId}`;
  await tx`insert into app.stay_allocations ${tx(newRows)}`;
});
```

This order always passes rule 2: the allocations are written against the new dates, and the old
ones are gone before COMMIT.

The three guard triggers on `stay_allocations` fire in a fixed order and take their locks in that
order: the reservation row (`FOR SHARE`), then the unit row (`FOR SHARE`), then the queue of
allocation writers. What follows from that was run against this schema:

- A change of a unit's status and an allocation being written on that unit wait for each other.
  Whichever comes second sees the first: the allocation is refused with `SH001`, or the status
  changes and the allocation already written stays.
- A change of a reservation's dates and an allocation being written for it wait for each other.
  Whichever comes second is refused with `SH002` if the allocation no longer fits.
- A writer that is waiting for a reservation or unit row has not joined the queue yet, so these
  cases line up one behind the other and do not deadlock.

A deadlock (`40P01`: PostgreSQL ends one of the two transactions after about a second) is still
possible when two transactions change the same reservation or the same unit at the same moment
and each already holds something the other needs, for example one transaction that writes
allocations for several reservations while another edits one of them. Keep each reservation's
change in its own short transaction, touch the reservation row before its allocations, and treat
`40P01` as "try again".

## 5. Errors the application must expect

postgres.js raises `postgres.PostgresError`. Useful fields: `code` (the SQLSTATE),
`constraint_name`, `schema_name`, `table_name`, `column_name`, `message`, `detail`, `hint`.

| SQLSTATE | Raised by                                                                                                                                     | Meaning                                                                                                                                                                        | What the application does                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `23P01`  | Exclusion constraint `stay_allocations_no_overlap`                                                                                            | The unit already holds one of those nights                                                                                                                                     | Catch it, tell the person which unit and dates are taken (`UnitUnavailableError`) |
| `SH001`  | Trigger `stay_allocations_2_unit_in_service`. `table_name = 'stay_allocations'`, `column_name = 'unit_id'`                                    | The unit is out of service and would take new nights                                                                                                                           | Check the unit's status first and say so; the trigger is the backstop             |
| `SH002`  | Trigger `stay_allocations_1_within_reservation` (at the statement) and constraint trigger `reservations_allocations_within_dates` (at COMMIT) | An allocation lies outside its reservation's dates                                                                                                                             | A programming error: fix the write order or the dates computed                    |
| `SH003`  | Trigger `audit_log_append_only`. `table_name = 'audit_log'`                                                                                   | Something tried to UPDATE or DELETE the audit log                                                                                                                              | A programming error: write a new entry instead                                    |
| `23514`  | A check constraint; `constraint_name` says which (section 7)                                                                                  | A value breaks a rule of its column                                                                                                                                            | Validate at the boundary so this is never reached                                 |
| `23505`  | A unique constraint; `constraint_name` says which                                                                                             | Duplicate reference, code, email, external reference or token                                                                                                                  | For references: generate another and retry. Otherwise report the duplicate        |
| `23503`  | A foreign key; `constraint_name` says which                                                                                                   | A referenced row is missing, or a row that others refer to is being deleted                                                                                                    | Switch the row off instead of deleting it                                         |
| `23502`  | A `not null` column                                                                                                                           | A required value is missing                                                                                                                                                    | Validate at the boundary                                                          |
| `428C9`  | `audit_log.id`                                                                                                                                | An INSERT supplied an id for the identity column                                                                                                                               | Leave `id` out                                                                    |
| `40P01`  | PostgreSQL's deadlock detector                                                                                                                | Two transactions changed the same reservation or unit at the same moment and blocked each other (section 4). Not raised by two bookings for the same nights: those get `23P01` | Run the transaction again                                                         |

The messages of `SH001`, `SH002` and `SH003` are written for a developer's log, in plain words,
with a `hint`. They name the unit or the reservation reference:

```
SH001  Unit "Villa 4" (villa-4) is out of service and cannot take new allocations.
SH002  Allocation 2027-09-10 to 2027-09-15 falls outside reservation SR-4M8T2X (2027-09-10 to 2027-09-14).
SH002  Reservation SR-4M8T2X now runs 2027-09-10 to 2027-09-12, but its allocation of unit villa-5 still holds 2027-09-10 to 2027-09-14.
SH003  The audit log is append-only: UPDATE is not allowed.
```

Catching the overlap:

```ts
import postgres from 'postgres';

try {
  await sql.begin(async (tx) => {
    /* reservation row, then its allocations, then the audit entry */
  });
} catch (error) {
  if (
    error instanceof postgres.PostgresError &&
    error.code === '23P01' &&
    error.constraint_name === 'stay_allocations_no_overlap'
  ) {
    throw new UnitUnavailableError(/* unit and dates */);
  }
  throw error;
}
```

## 6. Enumerated types

All in schema `app`. postgres.js reads and writes them as plain strings (section 10 has the one
catch, filtering by a list).

| Type                        | Values, in order                                                                                            | Used by                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `unit_status`               | `active`, `out_of_service`                                                                                  | `units.status`                    |
| `channel_kind`              | `direct`, `offline`, `ota`                                                                                  | `channels.kind`                   |
| `channel_connection_status` | `not_applicable`, `not_connected`, `connected`, `error`                                                     | `channels.connection_status`      |
| `enquiry_status`            | `new`, `contacted`, `converted`, `declined`, `spam`, `closed`                                               | `enquiries.status`                |
| `reservation_status`        | `tentative`, `confirmed`, `checked_in`, `checked_out`, `cancelled`, `no_show`                               | `reservations.status`             |
| `payment_status`            | `not_requested`, `pending`, `paid`, `refunded`                                                              | `reservations.payment_status`     |
| `allocation_kind`           | `reservation`, `block`, `external_hold`                                                                     | `stay_allocations.kind`           |
| `rate_basis`                | `per_person_per_night`, `per_unit_per_night`                                                                | `rate_plans.basis`                |
| `listing_mapping_status`    | `unmapped`, `mapped`, `paused`                                                                              | `channel_listings.mapping_status` |
| `sync_direction`            | `inbound`, `outbound`                                                                                       | `sync_runs.direction`             |
| `sync_scope`                | `availability`, `reservations`, `rates`, `content`                                                          | `sync_runs.scope`                 |
| `sync_run_status`           | `queued`, `running`, `succeeded`, `failed`, `skipped`                                                       | `sync_runs.status`                |
| `sync_trigger`              | `manual`, `schedule`, `webhook`                                                                             | `sync_runs.trigger`               |
| `sync_event_action`         | `created`, `updated`, `cancelled`, `skipped`, `conflict`, `error`                                           | `sync_events.action`              |
| `admin_role`                | `owner`, `manager`                                                                                          | `admin_users.role`                |
| `notification_kind`         | `enquiry_received_owner`, `enquiry_ack_guest`, `reservation_confirmed_guest`, `reservation_cancelled_guest` | `notification_outbox.kind`        |
| `notification_status`       | `pending`, `sent`, `failed`, `skipped_not_configured`                                                       | `notification_outbox.status`      |

What the values mean where the name does not say it all:

- **`unit_status`**: `out_of_service` keeps the nights the unit already holds and takes no new
  ones (`SH001`).
- **`channel_kind`**: `direct` is the homestay's own website; `offline` is a booking the owner
  takes by phone, WhatsApp or in person; `ota` is an online travel agency.
- **`channel_connection_status`**: only an `ota` channel has a connection state. Every other
  channel is `not_applicable`, and an `ota` channel can never be `not_applicable` (check
  `channels_connection_matches_kind`). `not_connected` is the state of Airbnb and MakeMyTrip in
  Phase 1; nothing in Phase 1 sets `connected` or `error`.
- **`enquiry_status`**: `new` (not yet answered), `contacted` (the owner has replied),
  `converted` (a reservation was made from it), `declined` (the homestay could not take it),
  `spam`, `closed` (finished without a booking).
- **`reservation_status`**: `tentative` (held, not yet confirmed with the guest), `confirmed`,
  `checked_in`, `checked_out`, `cancelled`, `no_show`. The first four hold nights; the last two
  release them (section 4).
- **`payment_status`**: the owner's own record. Nothing in this system collects money.
- **`listing_mapping_status`**: `unmapped` (recorded, not yet matched to the channel's listing),
  `mapped` (matched), `paused` (matched, set aside by the owner).
- **`notification_status`**: `pending` (waiting to be sent), `sent` (handed to the mail server),
  `failed` (tried and gave up, see `last_error`), `skipped_not_configured` (email is not set up,
  so nothing was sent).

Adding a value later: `alter type app.<type> add value '<value>'` in a new migration. A value
added this way cannot be used in the same migration file (the runner applies each file in one
transaction), so put statements that use it in the next file.

## 7. Tables

In the column tables, **Null** says whether the column may be null and **Default** is what an
INSERT gets when it leaves the column out. Constraint names are given because
`error.constraint_name` reports them.

### 7.1 `app.properties`

The homestay and its booking settings. One row in Phase 1; every other table hangs off it.

| Column                   | Type             | Null | Default             | Meaning                                                                                                                        |
| ------------------------ | ---------------- | ---- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`                     | `uuid`           | no   | `gen_random_uuid()` | Primary key                                                                                                                    |
| `slug`                   | `text`           | no   |                     | Stable identifier used by code: `siri-homestay`                                                                                |
| `name`                   | `text`           | no   |                     | Name shown to people                                                                                                           |
| `timezone`               | `text`           | no   | `'Asia/Kolkata'`    | IANA zone name. "Today" and every stay date are read in this zone                                                              |
| `currency`               | `text`           | no   | `'INR'`             | ISO 4217 code, three capital letters                                                                                           |
| `check_in_time`          | `time`           | yes  |                     | Null until the owner confirms it. Nothing may state a time while it is null                                                    |
| `check_out_time`         | `time`           | yes  |                     | As above                                                                                                                       |
| `min_nights`             | `integer`        | no   | `1`                 | Shortest stay an enquiry may ask for                                                                                           |
| `max_nights`             | `integer`        | no   | `30`                | Longest stay an enquiry may ask for                                                                                            |
| `booking_window_days`    | `integer`        | no   | `365`               | How many days ahead of today an enquiry may ask for                                                                            |
| `max_guests_per_enquiry` | `integer`        | no   | `40`                | Upper limit on adults plus children in one website enquiry                                                                     |
| `public_availability`    | `boolean`        | no   | `false`             | False: the public site says availability is confirmed after the enquiry. True: it may show a hint read from `stay_allocations` |
| `notify_email`           | `text`           | yes  |                     | Where new-enquiry notifications go when the owner has set an address in the dashboard                                          |
| `contact_phone`          | `text`           | yes  |                     | Contact phone number recorded with the property's settings                                                                     |
| `created_at`             | `timestamptz(3)` | no   | `now()`             |                                                                                                                                |
| `updated_at`             | `timestamptz(3)` | no   | `now()`             | Stamped by trigger                                                                                                             |

Constraints: `properties_pkey`; `properties_slug_key` (unique `slug`); `properties_slug_format`
(lower-case words joined by hyphens); `properties_name_not_blank`;
`properties_timezone_not_blank`; `properties_currency_format` (three capitals);
`properties_min_nights_check` (`>= 1`); `properties_max_nights_check` (`>= min_nights`);
`properties_booking_window_check` (`>= 1`); `properties_max_guests_check` (`>= 1`);
`properties_notify_email_format` (something@something, no spaces);
`properties_contact_phone_not_blank`.

The limits (`min_nights`, `max_nights`, `booking_window_days`, `max_guests_per_enquiry`) are
settings the application reads and applies; the database does not apply them to enquiries or
reservations.

### 7.2 `app.room_types`

What is sold: a kind of accommodation. Units are the physical rooms of a type.

| Column           | Type             | Null | Default             | Meaning                                                                                 |
| ---------------- | ---------------- | ---- | ------------------- | --------------------------------------------------------------------------------------- |
| `id`             | `uuid`           | no   | `gen_random_uuid()` | Primary key                                                                             |
| `property_id`    | `uuid`           | no   |                     | → `properties.id`                                                                       |
| `code`           | `text`           | no   |                     | Stable lower-case identifier, unique within the property (`villa`)                      |
| `name`           | `text`           | no   |                     | Name shown to people                                                                    |
| `summary`        | `text`           | yes  |                     | Short description                                                                       |
| `base_occupancy` | `integer`        | yes  |                     | Guests included in the base rate. Null until the owner confirms it                      |
| `max_occupancy`  | `integer`        | yes  |                     | Most guests one unit sleeps. Null until the owner confirms it                           |
| `is_published`   | `boolean`        | no   | `false`             | Whether the type may be offered to guests (for example as a choice on the enquiry form) |
| `sort_order`     | `integer`        | no   | `0`                 | Position in lists                                                                       |
| `created_at`     | `timestamptz(3)` | no   | `now()`             |                                                                                         |
| `updated_at`     | `timestamptz(3)` | no   | `now()`             | Stamped by trigger                                                                      |

Constraints: `room_types_pkey`; `room_types_property_id_fkey`; `room_types_property_code_key`
(unique `property_id, code`); `room_types_id_property_key` (unique `id, property_id`: the target
of the composite foreign keys that keep a row and its room type in the same property);
`room_types_code_format`; `room_types_name_not_blank`; `room_types_base_occupancy_check` and
`room_types_max_occupancy_check` (null or `>= 1`); `room_types_occupancy_order`
(`max_occupancy >= base_occupancy` when both are set).

### 7.3 `app.units`

Physical inventory: one row per villa that can be given to a guest.

| Column         | Type              | Null | Default             | Meaning                                                                    |
| -------------- | ----------------- | ---- | ------------------- | -------------------------------------------------------------------------- |
| `id`           | `uuid`            | no   | `gen_random_uuid()` | Primary key                                                                |
| `property_id`  | `uuid`            | no   |                     | → `properties.id`                                                          |
| `room_type_id` | `uuid`            | no   |                     | → `room_types.id`, which must belong to the same property                  |
| `code`         | `text`            | no   |                     | Stable lower-case identifier, unique within the property (`villa-3`)       |
| `name`         | `text`            | no   |                     | Name shown to people (`Villa 3`)                                           |
| `status`       | `app.unit_status` | no   | `'active'`          | `out_of_service` keeps existing allocations and refuses new ones (`SH001`) |
| `sort_order`   | `integer`         | no   | `0`                 | Position in lists and on the calendar                                      |
| `notes`        | `text`            | yes  |                     | Owner's private notes about the unit                                       |
| `created_at`   | `timestamptz(3)`  | no   | `now()`             |                                                                            |
| `updated_at`   | `timestamptz(3)`  | no   | `now()`             | Stamped by trigger                                                         |

Constraints: `units_pkey`; `units_property_id_fkey`; `units_room_type_fkey`
(`(room_type_id, property_id)` → `room_types (id, property_id)`); `units_property_code_key`
(unique `property_id, code`); `units_id_property_key` (unique `id, property_id`, target of
`channel_listings_unit_fkey`); `units_code_format`; `units_name_not_blank`.

Index: `units_room_type_id_idx (room_type_id)`.

### 7.4 `app.guests`

People who enquired or stayed. One person may have many enquiries and reservations.

| Column             | Type             | Null | Default             | Meaning                                                                                                   |
| ------------------ | ---------------- | ---- | ------------------- | --------------------------------------------------------------------------------------------------------- |
| `id`               | `uuid`           | no   | `gen_random_uuid()` | Primary key                                                                                               |
| `full_name`        | `text`           | no   |                     | Name as given                                                                                             |
| `email`            | `text`           | yes  |                     | The address as the guest gave it                                                                          |
| `phone`            | `text`           | yes  |                     | The number as the guest gave it                                                                           |
| `email_normalised` | `text`           | yes  |                     | Lower-case form of `email`, used to recognise a returning guest. Always set when `email` is set           |
| `phone_normalised` | `text`           | yes  |                     | Digits of `phone` with an optional leading `+`. May be null when the number given could not be normalised |
| `country`          | `text`           | yes  |                     | Where the guest is from, as given                                                                         |
| `notes`            | `text`           | yes  |                     | Owner's private notes about the guest                                                                     |
| `created_at`       | `timestamptz(3)` | no   | `now()`             |                                                                                                           |
| `updated_at`       | `timestamptz(3)` | no   | `now()`             | Stamped by trigger                                                                                        |

Constraints:

| Name                                  | Rule                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `guests_pkey`                         | Primary key                                                                           |
| `guests_full_name_not_blank`          | `full_name` has at least one non-space character                                      |
| `guests_contact_required`             | **At least one of `email` and `phone` is set**                                        |
| `guests_email_format`                 | `email`, when set, looks like something@something with no spaces (so `''` is refused) |
| `guests_phone_not_blank`              | `phone`, when set, is not blank                                                       |
| `guests_email_normalised_paired`      | `email_normalised` is set exactly when `email` is set                                 |
| `guests_email_normalised_lowercase`   | `email_normalised` equals its own lower-case form and has the same shape as an email  |
| `guests_phone_normalised_needs_phone` | `phone_normalised` cannot be set without `phone`                                      |
| `guests_phone_normalised_format`      | `phone_normalised` matches `^\+?[0-9]+$`                                              |

There is deliberately no unique constraint on the normalised columns: two members of a family
can share an email address or a phone. The application looks a returning guest up with
`where email_normalised = lower(...)` or `where phone_normalised = ...`.

Indexes: `guests_email_normalised_idx (email_normalised) where email_normalised is not null`;
`guests_phone_normalised_idx (phone_normalised) where phone_normalised is not null`.

### 7.5 `app.channels`

Where a booking comes from. Every enquiry and reservation names one.

| Column              | Type                            | Null | Default             | Meaning                                                                                                           |
| ------------------- | ------------------------------- | ---- | ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `id`                | `uuid`                          | no   | `gen_random_uuid()` | Primary key                                                                                                       |
| `code`              | `text`                          | no   |                     | Stable identifier used by code: `direct_website`, `phone`, `whatsapp`, `walk_in`, `airbnb`, `makemytrip`, `other` |
| `name`              | `text`                          | no   |                     | Name shown in the dashboard                                                                                       |
| `kind`              | `app.channel_kind`              | no   |                     | `direct`, `offline` or `ota`                                                                                      |
| `connection_status` | `app.channel_connection_status` | no   | `'not_applicable'`  | For OTA channels only: `not_connected` until a real integration exists                                            |
| `is_active`         | `boolean`                       | no   | `true`              | Whether the owner can pick the channel as the source of a new reservation. Says nothing about a connection        |
| `created_at`        | `timestamptz(3)`                | no   | `now()`             |                                                                                                                   |
| `updated_at`        | `timestamptz(3)`                | no   | `now()`             | Stamped by trigger                                                                                                |

`code` is `text`, not an enumerated type, so a later channel is one INSERT and no type change.

Constraints: `channels_pkey`; `channels_code_key` (unique `code`); `channels_code_format`
(lower-case words joined by underscores); `channels_name_not_blank`;
`channels_connection_matches_kind` (`kind = 'ota'` exactly when
`connection_status <> 'not_applicable'`).

### 7.6 `app.admin_users`

People who can sign in to the dashboard. Rows are deactivated, not deleted: the audit log and
the records they created refer to them.

| Column               | Type             | Null | Default             | Meaning                                                                  |
| -------------------- | ---------------- | ---- | ------------------- | ------------------------------------------------------------------------ |
| `id`                 | `uuid`           | no   | `gen_random_uuid()` | Primary key                                                              |
| `email`              | `text`           | no   |                     | Sign-in name. Stored lower-case; look it up with `lower(input)`          |
| `display_name`       | `text`           | no   |                     | Name shown in the dashboard and used as the audit label                  |
| `password_hash`      | `text`           | no   |                     | scrypt hash with its salt. Never a password                              |
| `role`               | `app.admin_role` | no   | `'manager'`         | `owner` or `manager`                                                     |
| `is_active`          | `boolean`        | no   | `true`              | False: cannot sign in                                                    |
| `session_version`    | `integer`        | no   | `1`                 | Copied into each session token. Raising it signs the user out everywhere |
| `failed_login_count` | `integer`        | no   | `0`                 | Consecutive failed sign-ins; reset to 0 by a successful one              |
| `locked_until`       | `timestamptz(3)` | yes  |                     | Sign-in is refused until this moment. Null when not locked               |
| `last_login_at`      | `timestamptz(3)` | yes  |                     | Last successful sign-in                                                  |
| `created_at`         | `timestamptz(3)` | no   | `now()`             |                                                                          |
| `updated_at`         | `timestamptz(3)` | no   | `now()`             | Stamped by trigger                                                       |

Constraints: `admin_users_pkey`; `admin_users_email_key` (unique `email`);
`admin_users_email_lowercase` (`email = lower(email)`); `admin_users_email_format`;
`admin_users_display_name_not_blank`; `admin_users_password_hash_not_blank`;
`admin_users_session_version_check` (`>= 1`); `admin_users_failed_login_count_check` (`>= 0`).

### 7.7 `app.enquiries`

A request sent from the website. An enquiry never holds nights; the owner answers it and may
convert it into a reservation.

| Column              | Type                 | Null | Default             | Meaning                                                                                                              |
| ------------------- | -------------------- | ---- | ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`                | `uuid`               | no   | `gen_random_uuid()` | Primary key                                                                                                          |
| `reference`         | `text`               | no   |                     | What the guest quotes: `SH-` and 4 to 12 capital letters and digits. Unique                                          |
| `property_id`       | `uuid`               | no   |                     | → `properties.id`                                                                                                    |
| `guest_id`          | `uuid`               | no   |                     | → `guests.id`                                                                                                        |
| `room_type_id`      | `uuid`               | yes  |                     | → `room_types.id` of the same property: the type asked for, when the form offered a choice                           |
| `preferred_room`    | `text`               | yes  |                     | The room-journey page the guest came from (`timber-room`). A hint for the owner, not a promise of a particular villa |
| `check_in`          | `date`               | no   |                     | Arrival day                                                                                                          |
| `check_out`         | `date`               | no   |                     | Departure day, exclusive                                                                                             |
| `adults`            | `integer`            | no   |                     | At least 1                                                                                                           |
| `children`          | `integer`            | no   | `0`                 | 0 or more                                                                                                            |
| `units_requested`   | `integer`            | no   | `1`                 | How many villas the guest asked for, 1 to 20                                                                         |
| `message`           | `text`               | yes  |                     | The guest's own words                                                                                                |
| `status`            | `app.enquiry_status` | no   | `'new'`             |                                                                                                                      |
| `source_channel_id` | `uuid`               | no   |                     | → `channels.id`. `direct_website` for everything the public form sends                                               |
| `consent_at`        | `timestamptz(3)`     | no   |                     | When the guest agreed to be contacted about this enquiry                                                             |
| `ip_hash`           | `text`               | yes  |                     | Salted SHA-256 of the sender's address. The address itself is never stored                                           |
| `user_agent`        | `text`               | yes  |                     | Browser identification as sent                                                                                       |
| `handled_by`        | `uuid`               | yes  |                     | → `admin_users.id`: who last changed the status                                                                      |
| `handled_at`        | `timestamptz(3)`     | yes  |                     | When                                                                                                                 |
| `internal_notes`    | `text`               | yes  |                     | Owner's private notes. Never shown to the guest                                                                      |
| `created_at`        | `timestamptz(3)`     | no   | `now()`             | When the enquiry arrived                                                                                             |
| `updated_at`        | `timestamptz(3)`     | no   | `now()`             | Stamped by trigger                                                                                                   |

Constraints:

| Name                               | Rule                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `enquiries_pkey`                   | Primary key                                                                                         |
| `enquiries_reference_key`          | Unique `reference`                                                                                  |
| `enquiries_reference_format`       | `reference` matches `^SH-[0-9A-Z]{4,12}$`                                                           |
| `enquiries_property_id_fkey`       | → `properties (id)`                                                                                 |
| `enquiries_guest_id_fkey`          | → `guests (id)`                                                                                     |
| `enquiries_room_type_fkey`         | `(room_type_id, property_id)` → `room_types (id, property_id)`; skipped when `room_type_id` is null |
| `enquiries_source_channel_id_fkey` | → `channels (id)`                                                                                   |
| `enquiries_handled_by_fkey`        | → `admin_users (id)`                                                                                |
| `enquiries_dates_check`            | `check_out > check_in`                                                                              |
| `enquiries_adults_check`           | `adults >= 1`                                                                                       |
| `enquiries_children_check`         | `children >= 0`                                                                                     |
| `enquiries_units_requested_check`  | `units_requested` between 1 and 20                                                                  |
| `enquiries_ip_hash_format`         | `ip_hash` is null or matches `^[A-Za-z0-9+/=_-]{32,128}$`                                           |

`preferred_room`, `message` and `user_agent` come from the public and carry no format rule: the
form validates and caps them, and the database stores what it is given.

Indexes: `enquiries_status_created_at_idx (status, created_at desc)` for the dashboard list
filtered by status; `enquiries_created_at_idx (created_at desc)` for the unfiltered list;
`enquiries_check_in_idx (check_in)`; `enquiries_guest_id_idx (guest_id)`.

### 7.8 `app.reservations`

A stay the owner has entered or accepted. Its nights are held by `stay_allocations` rows, one
per unit.

| Column                | Type                     | Null | Default             | Meaning                                                                                             |
| --------------------- | ------------------------ | ---- | ------------------- | --------------------------------------------------------------------------------------------------- |
| `id`                  | `uuid`                   | no   | `gen_random_uuid()` | Primary key                                                                                         |
| `reference`           | `text`                   | no   |                     | What the guest quotes: `SR-` and 4 to 12 capital letters and digits. Unique                         |
| `property_id`         | `uuid`                   | no   |                     | → `properties.id`                                                                                   |
| `guest_id`            | `uuid`                   | no   |                     | → `guests.id`                                                                                       |
| `enquiry_id`          | `uuid`                   | yes  |                     | → `enquiries.id`: the website enquiry this stay grew out of, if any                                 |
| `status`              | `app.reservation_status` | no   | `'tentative'`       | Section 4 says which statuses hold nights                                                           |
| `check_in`            | `date`                   | no   |                     | Arrival day                                                                                         |
| `check_out`           | `date`                   | no   |                     | Departure day, exclusive                                                                            |
| `adults`              | `integer`                | no   |                     | At least 1                                                                                          |
| `children`            | `integer`                | no   | `0`                 | 0 or more                                                                                           |
| `source_channel_id`   | `uuid`                   | no   |                     | → `channels.id`: where the booking came from. Required                                              |
| `external_reference`  | `text`                   | yes  |                     | The booking's identifier on the source channel (an OTA confirmation code). Unique within a channel  |
| `external_payload`    | `jsonb`                  | yes  |                     | The source channel's own record of the booking, kept as received. Null for bookings entered by hand |
| `quoted_total_minor`  | `integer`                | yes  |                     | Total the owner quoted, in minor units of `currency`. Null when nothing was quoted                  |
| `currency`            | `text`                   | no   | `'INR'`             | ISO 4217 code                                                                                       |
| `payment_status`      | `app.payment_status`     | no   | `'not_requested'`   | The owner's record of whether the guest has paid. Nothing here collects money                       |
| `notes`               | `text`                   | yes  |                     | Owner's notes                                                                                       |
| `cancelled_at`        | `timestamptz(3)`         | yes  |                     | Set exactly while `status = 'cancelled'`; cleared when a cancelled stay is reopened                 |
| `cancellation_reason` | `text`                   | yes  |                     | Why it was cancelled                                                                                |
| `created_by`          | `uuid`                   | yes  |                     | → `admin_users.id`: who entered it. Null when no dashboard user did (for example an import)         |
| `created_at`          | `timestamptz(3)`         | no   | `now()`             |                                                                                                     |
| `updated_at`          | `timestamptz(3)`         | no   | `now()`             | Stamped by trigger                                                                                  |

Constraints:

| Name                                          | Rule                                                                                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reservations_pkey`                           | Primary key                                                                                                                                        |
| `reservations_reference_key`                  | Unique `reference`                                                                                                                                 |
| `reservations_reference_format`               | `reference` matches `^SR-[0-9A-Z]{4,12}$`                                                                                                          |
| `reservations_property_id_fkey`               | → `properties (id)`                                                                                                                                |
| `reservations_guest_id_fkey`                  | → `guests (id)`                                                                                                                                    |
| `reservations_enquiry_id_fkey`                | → `enquiries (id)`                                                                                                                                 |
| `reservations_source_channel_id_fkey`         | → `channels (id)`                                                                                                                                  |
| `reservations_created_by_fkey`                | → `admin_users (id)`                                                                                                                               |
| `reservations_channel_external_reference_key` | Unique `(source_channel_id, external_reference)`. Rows without an external reference never collide. Usable as an upsert target by a Phase 2 import |
| `reservations_external_reference_not_blank`   | `external_reference` is null or not blank                                                                                                          |
| `reservations_dates_check`                    | `check_out > check_in`                                                                                                                             |
| `reservations_adults_check`                   | `adults >= 1`                                                                                                                                      |
| `reservations_children_check`                 | `children >= 0`                                                                                                                                    |
| `reservations_quoted_total_check`             | `quoted_total_minor` is null or `>= 0`                                                                                                             |
| `reservations_currency_format`                | Three capital letters                                                                                                                              |
| `reservations_cancelled_at_matches_status`    | `cancelled_at` is set exactly when `status = 'cancelled'`. Cancelling must set it in the same UPDATE; reopening must clear it in the same UPDATE   |
| `reservations_allocations_within_dates`       | Constraint trigger, deferred to COMMIT: after a change of `check_in` or `check_out` no allocation may lie outside the new dates (`SH002`)          |

Indexes: `reservations_status_check_in_idx (status, check_in)`;
`reservations_check_in_idx (check_in)` for arrivals; `reservations_check_out_idx (check_out)`
for departures; `reservations_created_at_idx (created_at desc)`;
`reservations_guest_id_idx (guest_id)`;
`reservations_enquiry_id_idx (enquiry_id) where enquiry_id is not null`.

### 7.9 `app.stay_allocations`

The one source of truth for which unit is taken on which nights. Section 4 explains the rules.

| Column               | Type                  | Null | Default             | Meaning                                                                                                  |
| -------------------- | --------------------- | ---- | ------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`                 | `uuid`                | no   | `gen_random_uuid()` | Primary key                                                                                              |
| `unit_id`            | `uuid`                | no   |                     | → `units.id`                                                                                             |
| `kind`               | `app.allocation_kind` | no   |                     | `reservation`, `block` or `external_hold`                                                                |
| `reservation_id`     | `uuid`                | yes  |                     | → `reservations.id`, `on delete cascade`. Set exactly when `kind = 'reservation'`                        |
| `starts_on`          | `date`                | no   |                     | First night held                                                                                         |
| `ends_on`            | `date`                | no   |                     | Exclusive: the day the unit is free again                                                                |
| `reason`             | `text`                | yes  |                     | Why the owner blocked the nights (blocks only)                                                           |
| `external_reference` | `text`                | yes  |                     | Identifier of the event on the other calendar (external holds only)                                      |
| `is_active`          | `boolean`             | no   | `true`              | True while the row holds its nights. False once released: kept for history, ignored by the overlap check |
| `created_by`         | `uuid`                | yes  |                     | → `admin_users.id`. Null when no dashboard user made it (for example an import)                          |
| `created_at`         | `timestamptz(3)`      | no   | `now()`             |                                                                                                          |
| `updated_at`         | `timestamptz(3)`      | no   | `now()`             | Stamped by trigger                                                                                       |

Constraints:

| Name                                        | Rule                                                                                                 | SQLSTATE |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------- |
| `stay_allocations_pkey`                     | Primary key                                                                                          | `23505`  |
| `stay_allocations_unit_id_fkey`             | → `units (id)`, restrict                                                                             | `23503`  |
| `stay_allocations_reservation_id_fkey`      | → `reservations (id)`, **cascade**                                                                   | `23503`  |
| `stay_allocations_created_by_fkey`          | → `admin_users (id)`, restrict                                                                       | `23503`  |
| `stay_allocations_dates_check`              | `ends_on > starts_on`                                                                                | `23514`  |
| `stay_allocations_kind_matches_reservation` | `(kind = 'reservation') = (reservation_id is not null)`                                              | `23514`  |
| **`stay_allocations_no_overlap`**           | `exclude using gist (unit_id with =, daterange(starts_on, ends_on, '[)') with &&) where (is_active)` | `23P01`  |

Triggers (section 8), in the order they fire: `stay_allocations_1_within_reservation` (`SH002`),
`stay_allocations_2_unit_in_service` (`SH001`), `stay_allocations_3_serialise_writes`,
`stay_allocations_set_updated_at`.

Indexes: `stay_allocations_no_overlap` (the GiST index behind the constraint, active rows only);
`stay_allocations_unit_dates_idx (unit_id, starts_on, ends_on)` for one unit's calendar;
`stay_allocations_active_dates_idx (starts_on, ends_on) where is_active` for occupancy across
all units in a date window;
`stay_allocations_reservation_id_idx (reservation_id) where reservation_id is not null`.

A typical availability query, nights `$from` up to but not including `$to`:

```sql
select a.unit_id, a.starts_on, a.ends_on, a.kind
from app.stay_allocations a
where a.is_active
  and a.starts_on < $to
  and a.ends_on > $from;
```

A unit is free for the whole window when it has no such row and its `status` is `active`.

### 7.10 `app.rate_plans`

Tariffs the owner keeps for reference and quoting. The public site shows no prices.

| Column         | Type             | Null | Default             | Meaning                                                                            |
| -------------- | ---------------- | ---- | ------------------- | ---------------------------------------------------------------------------------- |
| `id`           | `uuid`           | no   | `gen_random_uuid()` | Primary key                                                                        |
| `property_id`  | `uuid`           | no   |                     | → `properties.id`                                                                  |
| `room_type_id` | `uuid`           | yes  |                     | → `room_types.id` of the same property. Null when the rate is not tied to one type |
| `name`         | `text`           | no   |                     | Name of the rate                                                                   |
| `basis`        | `app.rate_basis` | no   |                     | `per_person_per_night` or `per_unit_per_night`                                     |
| `amount_minor` | `integer`        | no   |                     | Price in minor units of `currency`: `600000` is Rs 6,000                           |
| `currency`     | `text`           | no   | `'INR'`             | ISO 4217 code                                                                      |
| `includes`     | `text`           | yes  |                     | What the price covers, in the owner's words                                        |
| `conditions`   | `text`           | yes  |                     | When the rate applies (days of the week, group size and so on)                     |
| `source_note`  | `text`           | yes  |                     | Where the figure came from and how far it can be trusted                           |
| `is_published` | `boolean`        | no   | `false`             | False unless the owner decides a rate may be shown                                 |
| `valid_from`   | `date`           | yes  |                     | First day the rate applies. Null: no start limit                                   |
| `valid_to`     | `date`           | yes  |                     | Last day the rate applies, **inclusive**. Null: no end limit                       |
| `created_at`   | `timestamptz(3)` | no   | `now()`             |                                                                                    |
| `updated_at`   | `timestamptz(3)` | no   | `now()`             | Stamped by trigger                                                                 |

Constraints: `rate_plans_pkey`; `rate_plans_property_id_fkey`; `rate_plans_room_type_fkey`
(`(room_type_id, property_id)` → `room_types (id, property_id)`); `rate_plans_name_not_blank`;
`rate_plans_amount_check` (`>= 0`); `rate_plans_currency_format`; `rate_plans_validity_check`
(`valid_to >= valid_from` when both are set).

Indexes: `rate_plans_property_id_idx (property_id)`;
`rate_plans_room_type_id_idx (room_type_id) where room_type_id is not null`.

### 7.11 `app.channel_listings`

Reference fields that tie a room type, or one unit, to its listing on a channel. In Phase 1
the table only stores what the owner types into the dashboard; nothing is fetched or pushed.

| Column                  | Type                         | Null | Default             | Meaning                                                                                                                      |
| ----------------------- | ---------------------------- | ---- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `id`                    | `uuid`                       | no   | `gen_random_uuid()` | Primary key                                                                                                                  |
| `channel_id`            | `uuid`                       | no   |                     | → `channels.id`                                                                                                              |
| `property_id`           | `uuid`                       | no   |                     | → `properties.id`                                                                                                            |
| `room_type_id`          | `uuid`                       | no   |                     | → `room_types.id` of the same property                                                                                       |
| `unit_id`               | `uuid`                       | yes  |                     | → `units.id` of the same property. Set when the listing is one particular villa; null when it sells the room type as a whole |
| `external_listing_id`   | `text`                       | yes  |                     | The channel's identifier for the listing or hotel                                                                            |
| `external_listing_url`  | `text`                       | yes  |                     | Public address of the listing. `http://` or `https://` only                                                                  |
| `external_room_id`      | `text`                       | yes  |                     | The channel's identifier for a room category inside the listing, where the channel has one                                   |
| `calendar_import_url`   | `text`                       | yes  |                     | Address of the channel's calendar feed for this listing. A reference field: nothing in Phase 1 fetches it                    |
| `calendar_export_token` | `text`                       | yes  |                     | Unguessable token reserved for this listing's outgoing calendar feed. Unique. No route serves a feed in Phase 1              |
| `mapping_status`        | `app.listing_mapping_status` | no   | `'unmapped'`        | `unmapped`, `mapped` or `paused`                                                                                             |
| `notes`                 | `text`                       | yes  |                     | Owner's notes                                                                                                                |
| `last_synced_at`        | `timestamptz(3)`             | yes  |                     | When a sync with the channel last completed for this listing. Nothing in Phase 1 sets it                                     |
| `created_at`            | `timestamptz(3)`             | no   | `now()`             |                                                                                                                              |
| `updated_at`            | `timestamptz(3)`             | no   | `now()`             | Stamped by trigger                                                                                                           |

Constraints:

| Name                                             | Rule                                                                                                                                                                                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `channel_listings_pkey`                          | Primary key                                                                                                                                                                                                                                               |
| `channel_listings_channel_id_fkey`               | → `channels (id)`                                                                                                                                                                                                                                         |
| `channel_listings_property_id_fkey`              | → `properties (id)`                                                                                                                                                                                                                                       |
| `channel_listings_room_type_fkey`                | `(room_type_id, property_id)` → `room_types (id, property_id)`                                                                                                                                                                                            |
| `channel_listings_unit_fkey`                     | `(unit_id, property_id)` → `units (id, property_id)`; skipped when `unit_id` is null                                                                                                                                                                      |
| `channel_listings_calendar_export_token_key`     | Unique `calendar_export_token`                                                                                                                                                                                                                            |
| `channel_listings_calendar_export_token_format`  | Token is null or 32 to 128 characters of `A-Z a-z 0-9 _ -`                                                                                                                                                                                                |
| `channel_listings_external_listing_id_not_blank` | Null or not blank                                                                                                                                                                                                                                         |
| `channel_listings_external_room_id_not_blank`    | Null or not blank                                                                                                                                                                                                                                         |
| `channel_listings_external_listing_url_http`     | Null or starts with `http://` or `https://` and has no spaces. The dashboard renders it as a link, so `javascript:` and the like are refused                                                                                                              |
| `channel_listings_calendar_import_url_http`      | The same rule for `calendar_import_url`                                                                                                                                                                                                                   |
| `channel_listings_external_identity_key`         | Unique index on `(channel_id, external_listing_id, external_room_id, unit_id)`, nulls treated as equal, for rows that have an `external_listing_id`: the same external listing and room cannot be recorded twice for the same unit, or twice with no unit |

Indexes: `channel_listings_channel_id_idx (channel_id)`;
`channel_listings_room_type_id_idx (room_type_id)`;
`channel_listings_unit_id_idx (unit_id) where unit_id is not null`.

### 7.12 `app.sync_runs`

One attempt to exchange data with a channel: what was tried, when, and how it ended. Nothing in
Phase 1 contacts a channel.

| Column          | Type                  | Null | Default             | Meaning                                                                 |
| --------------- | --------------------- | ---- | ------------------- | ----------------------------------------------------------------------- |
| `id`            | `uuid`                | no   | `gen_random_uuid()` | Primary key                                                             |
| `channel_id`    | `uuid`                | no   |                     | → `channels.id`                                                         |
| `listing_id`    | `uuid`                | yes  |                     | → `channel_listings.id`. Null for a run that covers the whole channel   |
| `direction`     | `app.sync_direction`  | no   |                     | `inbound`: from the channel to this database. `outbound`: the other way |
| `scope`         | `app.sync_scope`      | no   |                     | `availability`, `reservations`, `rates` or `content`                    |
| `status`        | `app.sync_run_status` | no   | `'queued'`          | `queued`, `running`, `succeeded`, `failed` or `skipped`                 |
| `trigger`       | `app.sync_trigger`    | no   |                     | What started the run: `manual`, `schedule` or `webhook`                 |
| `started_at`    | `timestamptz(3)`      | yes  |                     | When work began                                                         |
| `finished_at`   | `timestamptz(3)`      | yes  |                     | When it ended                                                           |
| `items_seen`    | `integer`             | no   | `0`                 | Records examined                                                        |
| `items_changed` | `integer`             | no   | `0`                 | Records that led to a change on either side                             |
| `error_message` | `text`                | yes  |                     | Why it failed                                                           |
| `details`       | `jsonb`               | yes  |                     | Free-form diagnostic data for the run                                   |
| `created_at`    | `timestamptz(3)`      | no   | `now()`             | When the run was queued                                                 |
| `updated_at`    | `timestamptz(3)`      | no   | `now()`             | Stamped by trigger                                                      |

Constraints: `sync_runs_pkey`; `sync_runs_channel_id_fkey`; `sync_runs_listing_id_fkey` (a
listing that has runs cannot be deleted); `sync_runs_items_seen_check` and
`sync_runs_items_changed_check` (`>= 0`); `sync_runs_finished_after_started`
(`finished_at >= started_at` when both are set).

Indexes: `sync_runs_channel_created_at_idx (channel_id, created_at desc)`;
`sync_runs_listing_id_idx (listing_id) where listing_id is not null`.

`trigger` is an ordinary column name in PostgreSQL and needs no quoting.

### 7.13 `app.sync_events`

What a sync run did, record by record. Written once and not edited; deleted only together with
its run.

| Column        | Type                    | Null | Default             | Meaning                                                                        |
| ------------- | ----------------------- | ---- | ------------------- | ------------------------------------------------------------------------------ |
| `id`          | `uuid`                  | no   | `gen_random_uuid()` | Primary key                                                                    |
| `sync_run_id` | `uuid`                  | no   |                     | → `sync_runs.id`, `on delete cascade`                                          |
| `entity_type` | `text`                  | yes  |                     | Local table the event concerns, for example `reservation` or `stay_allocation` |
| `entity_id`   | `uuid`                  | yes  |                     | Id of the local row, when there is one. Not a foreign key                      |
| `external_id` | `text`                  | yes  |                     | The channel's identifier for the record                                        |
| `action`      | `app.sync_event_action` | no   |                     | `created`, `updated`, `cancelled`, `skipped`, `conflict` or `error`            |
| `message`     | `text`                  | yes  |                     | What happened, in words                                                        |
| `payload`     | `jsonb`                 | yes  |                     | The record as received or sent                                                 |
| `created_at`  | `timestamptz(3)`        | no   | `now()`             |                                                                                |

Constraints: `sync_events_pkey`; `sync_events_sync_run_id_fkey` (cascade).

Index: `sync_events_sync_run_id_idx (sync_run_id, created_at)`.

### 7.14 `app.rate_limit_hits`

Counters behind sign-in and enquiry throttling: one row per bucket, key and time window. Old
windows may be deleted at any time.

| Column         | Type             | Null | Default | Meaning                                                                      |
| -------------- | ---------------- | ---- | ------- | ---------------------------------------------------------------------------- |
| `bucket`       | `text`           | no   |         | What is being limited, for example `login` or `enquiry`                      |
| `key_hash`     | `text`           | no   |         | Hash of who is being limited (an account or an address). Never the raw value |
| `window_start` | `timestamptz(3)` | no   |         | Start of the fixed time window the count belongs to                          |
| `count`        | `integer`        | no   | `1`     | Hits in that window                                                          |

Constraints: `rate_limit_hits_pkey` (primary key `bucket, key_hash, window_start`);
`rate_limit_hits_bucket_not_blank`; `rate_limit_hits_key_hash_not_blank`;
`rate_limit_hits_count_check` (`>= 0`).

Index: `rate_limit_hits_window_start_idx (window_start)` for deleting old windows.

Counting a hit is one statement (inside the `do update`, `count` must be written with the table
name because the bare word is ambiguous there):

```sql
insert into app.rate_limit_hits (bucket, key_hash, window_start)
values ($bucket, $key_hash, $window_start)
on conflict (bucket, key_hash, window_start)
do update set count = app.rate_limit_hits.count + 1
returning count;
```

### 7.15 `app.audit_log`

Append-only record of who did what. UPDATE and DELETE are refused with `SH003`.

| Column           | Type             | Null | Default  | Meaning                                                                                                                                  |
| ---------------- | ---------------- | ---- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | `bigint`         | no   | identity | `generated always as identity`. Rises with every entry; the tie-breaker when two entries share a timestamp. An INSERT must not supply it |
| `at`             | `timestamptz(3)` | no   | `now()`  | Start of the transaction that made the change, so an entry and the row it describes carry the same time                                  |
| `actor_admin_id` | `uuid`           | yes  |          | → `admin_users.id`: the dashboard user who acted. Null for website visitors and for the system                                           |
| `actor_label`    | `text`           | no   |          | Who acted, in words that still read correctly after the user is renamed                                                                  |
| `action`         | `text`           | no   |          | Dotted verb, for example `reservation.create` or `auth.login_failed`                                                                     |
| `entity_type`    | `text`           | no   |          | Kind of record the action touched, for example `reservation`                                                                             |
| `entity_id`      | `text`           | yes  |          | Id of that record as text. Not a foreign key                                                                                             |
| `summary`        | `text`           | no   |          | One plain sentence for the dashboard                                                                                                     |
| `before`         | `jsonb`          | yes  |          | The fields that changed, as they were                                                                                                    |
| `after`          | `jsonb`          | yes  |          | The fields that changed, as they became                                                                                                  |
| `ip_hash`        | `text`           | yes  |          | Salted SHA-256 of the actor's address. The address itself is never stored                                                                |

Constraints: `audit_log_pkey`; `audit_log_actor_admin_id_fkey` (→ `admin_users (id)`, restrict:
a user with audit entries cannot be deleted); `audit_log_actor_label_not_blank`;
`audit_log_action_not_blank`; `audit_log_entity_type_not_blank`; `audit_log_summary_not_blank`;
`audit_log_ip_hash_format` (null or `^[A-Za-z0-9+/=_-]{32,128}$`).

Trigger: `audit_log_append_only` (section 8).

Indexes: `audit_log_at_idx (at desc, id desc)` for the dashboard list;
`audit_log_entity_idx (entity_type, entity_id, id desc)` for the history of one record;
`audit_log_actor_admin_id_idx (actor_admin_id, id desc) where actor_admin_id is not null`.

List the log newest first with `order by at desc, id desc`. `before`, `after` and `at` are
ordinary column names in PostgreSQL and need no quoting.

### 7.16 `app.notification_outbox`

Every message the site decided to send, whether or not email is configured. The dashboard reads
it to show what was sent, what failed and what was skipped.

| Column         | Type                      | Null | Default             | Meaning                                                                                          |
| -------------- | ------------------------- | ---- | ------------------- | ------------------------------------------------------------------------------------------------ |
| `id`           | `uuid`                    | no   | `gen_random_uuid()` | Primary key                                                                                      |
| `kind`         | `app.notification_kind`   | no   |                     | Which message it is                                                                              |
| `recipient`    | `text`                    | yes  |                     | Address the message is for. May be null only when the message could not be addressed (see below) |
| `subject`      | `text`                    | no   |                     | Subject line                                                                                     |
| `body_text`    | `text`                    | no   |                     | Plain-text body                                                                                  |
| `related_type` | `text`                    | yes  |                     | Kind of record the message is about: `enquiry` or `reservation`                                  |
| `related_id`   | `uuid`                    | yes  |                     | Id of that record. Not a foreign key                                                             |
| `status`       | `app.notification_status` | no   | `'pending'`         | `pending`, `sent`, `failed` or `skipped_not_configured`                                          |
| `attempts`     | `integer`                 | no   | `0`                 | How many times sending was tried                                                                 |
| `last_error`   | `text`                    | yes  |                     | Why the last attempt failed                                                                      |
| `sent_at`      | `timestamptz(3)`          | yes  |                     | When it was handed to the mail server                                                            |
| `created_at`   | `timestamptz(3)`          | no   | `now()`             |                                                                                                  |
| `updated_at`   | `timestamptz(3)`          | no   | `now()`             | Stamped by trigger                                                                               |

Constraints: `notification_outbox_pkey`; `notification_outbox_recipient_required` (`recipient`
may be null only while `status` is `skipped_not_configured` or `failed`: a `pending` or `sent`
message always has an address); `notification_outbox_recipient_not_blank`;
`notification_outbox_attempts_check` (`>= 0`).

Indexes: `notification_outbox_status_created_at_idx (status, created_at)` for "pending, oldest
first" and for the dashboard filter; `notification_outbox_related_idx (related_type, related_id)`
for the messages about one enquiry or reservation.

## 8. Triggers and functions

All functions are in schema `app`, written in PL/pgSQL, with `search_path` set to empty (every
name inside them is schema-qualified).

| Trigger                                                      | On                                                                                                  | Function                                        | What it does                                                                                                                               |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `<table>_set_updated_at` (13 tables)                         | `before update`, each row                                                                           | `set_updated_at()`                              | Sets `updated_at = now()`                                                                                                                  |
| `stay_allocations_1_within_reservation`                      | `before insert or update of reservation_id, starts_on, ends_on`, each row                           | `stay_allocations_guard_within_reservation()`   | Raises **`SH002`** when a reservation allocation starts before `check_in` or ends after `check_out`. Locks the reservation row `FOR SHARE` |
| `stay_allocations_2_unit_in_service`                         | `before insert or update of unit_id, starts_on, ends_on, is_active`, each row                       | `stay_allocations_guard_unit_in_service()`      | Raises **`SH001`** when an out-of-service unit would hold nights it does not already hold. Locks the unit row `FOR SHARE`                  |
| `stay_allocations_3_serialise_writes`                        | `before insert or update of unit_id, starts_on, ends_on, is_active`, each row, when `new.is_active` | `stay_allocations_serialise_writes()`           | Takes a transaction-level advisory lock so writers of active allocations run one after another (section 4)                                 |
| `reservations_allocations_within_dates` (constraint trigger) | `after update of check_in, check_out`, each row whose dates changed, **deferred to COMMIT**         | `reservations_guard_allocations_within_dates()` | Raises **`SH002`** when the transaction leaves an allocation outside the reservation's new dates                                           |
| `audit_log_append_only`                                      | `before update or delete`, each statement                                                           | `audit_log_reject_change()`                     | Raises **`SH003`** for every UPDATE or DELETE statement, whether or not it would touch a row                                               |

PostgreSQL fires triggers of the same kind on a table in name order. On `stay_allocations` the
order matters (section 4), which is why three trigger names carry a number.

The 13 tables with `set_updated_at`: `properties`, `room_types`, `units`, `guests`, `channels`,
`admin_users`, `enquiries`, `reservations`, `stay_allocations`, `rate_plans`, `channel_listings`,
`sync_runs`, `notification_outbox`. Their trigger names are `properties_set_updated_at`,
`room_types_set_updated_at`, `units_set_updated_at`, `guests_set_updated_at`,
`channels_set_updated_at`, `admin_users_set_updated_at`, `enquiries_set_updated_at`,
`reservations_set_updated_at`, `stay_allocations_set_updated_at`, `rate_plans_set_updated_at`,
`channel_listings_set_updated_at`, `sync_runs_set_updated_at`,
`notification_outbox_set_updated_at`.

`TRUNCATE` is not blocked on `audit_log`. It needs the `TRUNCATE` privilege, which only the
table's owner has unless it is granted; it is how automated tests reset the database (section 12)
and the only way to remove entries.

## 9. Base data (seed)

`db/seed/seed.ts` exports `seedBaseData(sql)`. `npm run dev` and `npm run start:local` call it on
every start when the database is on this computer, `npm run db:seed` runs it by hand, and the
test setup calls it once. It runs in one transaction, only ever INSERTs, and never changes or
restores a row that exists.

| What             | Rows                                                                                                                                                                                              | When it is added                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Property         | `slug = 'siri-homestay'`, name "Siri Homestay", `Asia/Kolkata`, `INR`, check-in and check-out time **null**, 1 to 30 nights, 365-day window, 40 guests per enquiry, `public_availability = false` | When no property with that slug exists  |
| Room type        | `villa` ("Villa"), occupancy null, published                                                                                                                                                      | Once, together with the property        |
| Units            | `villa-1` to `villa-5` ("Villa 1" to "Villa 5"), `active`, `sort_order` 1 to 5                                                                                                                    | Once, together with the property        |
| Draft rate plans | Two, `is_published = false` (below)                                                                                                                                                               | Once, together with the property        |
| Channels         | The seven below                                                                                                                                                                                   | Each one whenever its `code` is missing |

The room type, the villas and the draft rates belong to the owner once they exist: renaming or
removing one in the dashboard is not undone by the next start. To get them back, reset the local
database with `npm run db:reset`.

| Channel `code`   | `name`     | `kind`    | `connection_status` |
| ---------------- | ---------- | --------- | ------------------- |
| `direct_website` | Website    | `direct`  | `not_applicable`    |
| `phone`          | Phone      | `offline` | `not_applicable`    |
| `whatsapp`       | WhatsApp   | `offline` | `not_applicable`    |
| `walk_in`        | Walk-in    | `offline` | `not_applicable`    |
| `airbnb`         | Airbnb     | `ota`     | `not_connected`     |
| `makemytrip`     | MakeMyTrip | `ota`     | `not_connected`     |
| `other`          | Other      | `offline` | `not_applicable`    |

All seven are `is_active = true`, which only means the owner can choose them as the source of a
reservation entered by hand (a guest who booked through MakeMyTrip and is typed in by the owner
is a `makemytrip` reservation). It does not mean anything is connected.

| Draft rate plan `name`                     | `basis`                | `amount_minor` | `conditions`                                                       |
| ------------------------------------------ | ---------------------- | -------------- | ------------------------------------------------------------------ |
| Weekend and long weekend, twin sharing     | `per_unit_per_night`   | `600000`       | Weekends and long weekends. Two guests sharing.                    |
| Weekend and long weekend, multiple sharing | `per_person_per_night` | `250000`       | Weekends and long weekends. Bigger groups, several guests sharing. |

Both come from the Packages page of sirihomestay.in, last edited in November 2022
(`docs/source/PROPERTY_FACTS.md`, status C). Their `source_note` quotes the page, says it priced
per day without saying what the price covers, and says the figure is a draft to confirm with the
owner. `room_type_id`, `includes`, `valid_from` and `valid_to` are null.

No guests, enquiries, reservations, blocks, dashboard users, listings or notifications are
seeded. The calendar starts empty because nothing about real bookings was supplied. Dashboard
users come from `scripts/lib/dev-admin.ts` and `npm run admin:create`; fictional bookings for
automated tests come from `db/seed/seed-demo.ts`.

## 10. Using the schema from postgres.js

Each line below was run against this schema with postgres.js 3.4 and the connection options of
`src/lib/db.ts`.

| Column type                                   | Arrives in JavaScript as                            | Send it as                              |
| --------------------------------------------- | --------------------------------------------------- | --------------------------------------- |
| `uuid`, `text`, enumerated types              | `string`                                            | `string`                                |
| `date`                                        | `string` `'YYYY-MM-DD'` (set up in `src/lib/db.ts`) | `string` `'YYYY-MM-DD'`. Never a `Date` |
| `time`                                        | `string` `'13:00:00'`                               | `string` `'13:00'`                      |
| `timestamptz(3)`                              | `Date`, exact to the millisecond                    | `Date`, or `now()` in SQL               |
| `integer`                                     | `number`                                            | `number`                                |
| `bigint` (`audit_log.id`), and any `count(*)` | **`string`**                                        | Write `count(*)::int` to get a number   |
| `boolean`                                     | `boolean`                                           | `boolean`                               |
| `jsonb`                                       | The parsed value                                    | `sql.json(value)`                       |

Filtering an enumerated column:

```ts
await sql`select * from app.reservations where status = ${'confirmed'}`; // works
await sql`select * from app.reservations where status in ${sql(['confirmed', 'tentative'])}`; // works
await sql`select * from app.reservations
          where status = any(${sql.array(statuses)}::app.reservation_status[])`; // works
await sql`select * from app.reservations where status::text = any(${statuses})`; // works

await sql`select * from app.reservations where status = any(${statuses})`;
// fails: 22P02 malformed array literal
await sql`select * from app.reservations where status = any(${sql.array(statuses)})`;
// fails: 42883 operator does not exist: app.reservation_status = text
```

A list of ids needs none of this: `where id = any(${ids})` and `where id in ${sql(ids)}` both
work for `uuid`.

Transactions: `sql.begin(async (tx) => { ... })`. Use `tx` for every statement inside. An error
raised at COMMIT (the deferred `SH002` check) rejects the promise that `sql.begin` returns, so
catch errors around `sql.begin`, not around single statements inside it.

## 11. Writing audit entries

Application code writes `app.audit_log` through `recordAudit` in `src/lib/audit.ts` (server-only):

```ts
import { recordAudit, type Actor } from '@/lib/audit';

await sql.begin(async (tx) => {
  // ... the change itself ...
  await recordAudit(tx, {
    actor: { kind: 'admin', adminId: admin.id, label: admin.displayName },
    action: 'reservation.create',
    entityType: 'reservation',
    entityId: reservation.id,
    summary: `Created reservation ${reservation.reference}.`,
    after: { status: 'confirmed', check_in: '2027-03-01', check_out: '2027-03-04' },
    ipHash,
  });
});
```

- The first argument is the pool (`db()`) or a transaction (`tx`). Pass the transaction that makes
  the change: the entry then commits or rolls back with it.
- `Actor` is `{ kind: 'admin'; adminId; label }`, `{ kind: 'public'; label }` or
  `{ kind: 'system'; label }`. Only an admin actor fills `actor_admin_id`; the label is stored for
  all three and is what the dashboard shows.
- `entityId`, `before`, `after` and `ipHash` are optional. `before` and `after` take any value
  that JSON can carry: dates are stored as ISO strings, `undefined` fields are dropped, `bigint`
  becomes a string. `null` and `undefined` are stored as SQL null.
- `ipHash` is the salted hash of the caller's address, never the address: the database refuses
  anything that looks like one.
- It throws when the INSERT fails. Inside a transaction that undoes the change too, which is the
  intent: no change without its audit entry.

## 12. Resetting data in automated tests

`DELETE` cannot clear `audit_log` (`SH003`), and a guest, an enquiry or a dashboard user cannot be
deleted while another row refers to it. Reset with one `TRUNCATE` instead. This statement empties
everything that tests create and keeps the base data of section 9:

```sql
truncate app.stay_allocations, app.reservations, app.enquiries, app.guests,
         app.notification_outbox, app.audit_log, app.rate_limit_hits,
         app.sync_events, app.sync_runs, app.channel_listings, app.admin_users
  restart identity;
```

To keep the dashboard users, leave `app.admin_users` out of the list. Both forms were run against
this schema. A table can only be truncated together with every table that refers to it, which is
why the list is this long.

A test that wraps its work in a transaction and rolls it back never reaches COMMIT, so the
deferred half of `SH002` does not run in it.

## 13. What the database leaves to the application

These rules are in `docs/ARCHITECTURE.md` and belong to `src/lib/booking`. The database does not
enforce them:

- Which status may follow which (`tentative → confirmed → checked_in → checked_out`, and so on).
  Any status can be written; only `cancelled_at` is tied to the status.
- Setting `is_active` on a reservation's allocations when its status changes (section 4).
- That a reservation which holds nights has at least one allocation.
- That a reservation's units belong to the reservation's property.
- The property's limits: `min_nights`, `max_nights`, `booking_window_days`,
  `max_guests_per_enquiry`.
- Marking an enquiry `converted` when a reservation is made from it.
- What happens to nights already booked on a unit that is put out of service.
- Lower-casing an email before comparing it with `admin_users.email` or
  `guests.email_normalised`, and producing `phone_normalised`.
- Writing an audit entry for each change.

## 14. Changing the schema

- Never edit `0001_init.sql` once it has been applied to a database that matters. Add
  `db/migrations/0002_<name>.sql` (four digits, lower-case name with underscores). The runner
  applies files in name order, each in its own transaction, and records them in
  `app_meta.schema_migrations`.
- Because each file runs in a transaction, it cannot contain statements PostgreSQL refuses inside
  one, such as `create index concurrently`, and it cannot use an enum value that the same file
  adds.
- Keep this file in step with the migration: it is only useful while it is exact.
