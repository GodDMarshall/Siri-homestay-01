# Booking API

The booking core lives in `src/lib/booking` and `src/lib/dates.ts`. It is what the dashboard and
the enquiry form call to read and change guests, enquiries, reservations, blocks, villas, rates
and settings. This file is the reference for writing that code. The tables behind it are
described in `docs/DATABASE.md`; the rules it implements are in `docs/ARCHITECTURE.md`, section 6.

Contents: [1 Importing](#1-importing) · [2 Conventions](#2-conventions) ·
[3 What the caller does](#3-what-the-caller-does) · [4 Errors](#4-errors) ·
[5 Status machines](#5-status-machines) · [6 Transactions](#6-transactions) ·
[7 Dates](#7-dates-srclibdatests) · [8 Property and channels](#8-property-and-channels) ·
[9 Villas](#9-villas-room-types-and-units) · [10 Guests](#10-guests) ·
[11 Availability](#11-availability-and-the-calendar) · [12 Enquiries](#12-enquiries) ·
[13 Reservations](#13-reservations) · [14 Blocks](#14-blocks) · [15 Rate plans](#15-rate-plans) ·
[16 Dashboard](#16-dashboard) · [17 References](#17-references) ·
[18 Pure helpers](#18-pure-helpers) · [19 Audit entries](#19-audit-entries-written) ·
[20 Demo data and tests](#20-demo-data-and-tests)

## 1. Importing

Server code (server components, server actions, route handlers, scripts):

```ts
import { createReservation, UnitUnavailableError } from '@/lib/booking';
import { formatDate, todayInTimeZone } from '@/lib/dates';
```

`@/lib/booking` pulls in the database and is marked `server-only`. **Client components must not
import it.** They import the pure modules directly; these have no database code in them:

| Module                     | What is in it                                                            |
| -------------------------- | ------------------------------------------------------------------------ |
| `@/lib/dates`              | Calendar-date helpers (section 7)                                        |
| `@/lib/booking/types`      | Every type, and the status lists as constants                            |
| `@/lib/booking/status`     | Transition tables and `can…` helpers (section 5)                         |
| `@/lib/booking/errors`     | The error classes, `isBookingError`, `summariseBookingError`             |
| `@/lib/booking/rules`      | `checkEnquiryStay` and the limits, for early feedback in a form          |
| `@/lib/booking/contact`    | `normalisePhone`, `normaliseEmail`, `isPlausiblePhone`                   |
| `@/lib/booking/validation` | `guestInputSchema` and the Zod building blocks (pulls Zod into the page) |

Everything in the `booking/...` modules above is also exported from `@/lib/booking` for server code,
except the Zod building blocks of `validation` (from which it exports `guestInputSchema`,
`parseInput` and `issuesToFieldErrors`).

## 2. Conventions

| Topic      | Rule                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stay dates | `'YYYY-MM-DD'` strings, a day at the property (Asia/Kolkata). Never a `Date`. The end of a range is **exclusive**: `checkIn: '2027-03-01', checkOut: '2027-03-03'` is the nights of 1 and 2 March. `DateRange` is `{ startsOn, endsOn }` with the same meaning                                                                             |
| Timestamps | `Date` objects (`createdAt`, `consentAt`, `cancelledAt`, ...)                                                                                                                                                                                                                                                                              |
| Money      | Integer paise with a currency code: `quotedTotalMinor: 1200000` with `currency: 'INR'` is Rs 12,000. A record only: nothing here collects money                                                                                                                                                                                            |
| Ids        | UUID strings. A malformed id is a `ValidationError`, a well-formed id that matches nothing is a `NotFoundError`                                                                                                                                                                                                                            |
| Names      | camelCase in TypeScript for the snake_case columns: `check_in` is `checkIn`                                                                                                                                                                                                                                                                |
| Actor      | Every function that changes something takes `actor: Actor` from `@/lib/audit` and writes the audit entry itself, in the same transaction. Build it from the signed-in user: `{ kind: 'admin', adminId, label: displayName }`; the public form uses `{ kind: 'public', label: 'Website visitor' }`; scripts use `{ kind: 'system', label }` |
| `ipHash`   | Optional last argument of every changing function: the salted digest from `src/lib/security`, stored with the audit entry (and on an enquiry). Passing something that is not a digest, such as an address, throws a `TypeError`                                                                                                            |
| `sql`      | Optional last argument of every reading function: the pool (default) or an open transaction, so a read can see what the transaction has written                                                                                                                                                                                            |
| Lists      | Paged lists take `{ page?, pageSize? }` (1-based, default 25, at most 100) and return `Page<T>`: `{ items, total, page, pageSize, pageCount }`                                                                                                                                                                                             |
| No-ops     | Asking for what is already so (the current status, an unchanged value, removing a removed block) succeeds, changes nothing and writes no audit entry                                                                                                                                                                                       |
| Text input | Trimmed. For an optional field, blank and `null` mean "none". In an update, a field left out stays as it is and `null` or blank clears it                                                                                                                                                                                                  |
| Numbers    | Real numbers, not numeric strings: convert `FormData` values with `Number(...)`. `NaN` and fractions come back as a field message                                                                                                                                                                                                          |

## 3. What the caller does

The booking core changes data correctly and records who did it. It does **not** decide who may
call it. Each of these belongs to the server action or page that calls a booking function:

| Responsibility              | Detail                                                                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authentication              | Call `requireAdmin()` (`src/lib/auth`) before any dashboard read or change, in every server action. Booking functions never look at the session                                                                                                              |
| Roles                       | The contract says reopening a cancelled reservation is an owner's decision. `reopenCancelledReservation` does not check the role: the action does                                                                                                            |
| The actor                   | Build `Actor` from the verified session, never from form fields                                                                                                                                                                                              |
| Rate limiting, abuse checks | Before `createEnquiry`: rate limit per IP hash, honeypot field, minimum fill time (`src/lib/security`). The booking core has none of these                                                                                                                   |
| IP hashing                  | Hash the address with `src/lib/security` and pass the digest as `ipHash`. Never pass the address                                                                                                                                                             |
| Notifications               | Nothing here sends or queues a message. After (or together with, section 6) `createEnquiry`, confirming and cancelling, the caller enqueues the outbox rows through `src/lib/notify`. `Property.notifyEmail` is where the owner wants new-enquiry mail to go |
| Showing errors              | Catch `BookingError`s and show their messages (section 4). Anything else is a fault: log it, show a generic sentence                                                                                                                                         |
| Refreshing pages            | `revalidatePath`/`redirect` after a change. The booking core knows nothing about Next.js                                                                                                                                                                     |
| Public wording              | The services never say that dates are free or full. A public page may show availability only when `Property.publicAvailability` is true, and then only from real rows (section 11)                                                                           |
| Money                       | `quotedTotalMinor` and `paymentStatus` are the owner's notes. Do not build payment collection on them                                                                                                                                                        |

## 4. Errors

Every expected refusal is a subclass of `BookingError` with a `kind` and a message written to be
shown as it is: what happened and what to do next. All are exported from `@/lib/booking` and from
`@/lib/booking/errors`.

| Class                    | `kind`               | Thrown when                                                      | Extra fields                                                                                                                                                                                                                 |
| ------------------------ | -------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ValidationError`        | `validation`         | The input breaks a rule                                          | `fieldErrors: Record<string, string[]>` keyed by input field (nested: `guest.phone`, `unitIds.0`), `formErrors: string[]`. `message` is the first message                                                                    |
| `NotFoundError`          | `not_found`          | The record does not exist                                        | `entity` (`'reservation'`, `'enquiry'`, `'guest'`, `'unit'`, `'room type'`, `'block'`, `'rate plan'`, `'property'`, `'channel'`), `identifier`                                                                               |
| `UnitUnavailableError`   | `unit_unavailable`   | A unit cannot take the nights asked for. **Nothing was saved**   | `reason: 'taken' \| 'out_of_service'`, `unit: UnitRef \| null`, `requested: DateRange`, `conflicts: AllocationHolder[]` (earliest first, all the units asked for), and getters `conflict` (the first) and `conflictingDates` |
| `InvalidTransitionError` | `invalid_transition` | The status move is not allowed                                   | `entity: 'reservation' \| 'enquiry'`, `from`, `to`, `allowed: string[]` (what may follow `from`)                                                                                                                             |
| `ConflictError`          | `conflict`           | The request is valid but the state of the data does not allow it | `code` (below), `details: Record<string, unknown>`                                                                                                                                                                           |

`ConflictError.code`:

| Code                                | Meaning                                                                                           | `details`                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `reservation_not_editable`          | Dates, units of a checked-out, cancelled or no-show reservation cannot change                     | `reference`, `status`                |
| `stay_not_started`                  | Check-in or no-show was asked for before the check-in day                                         | `reference`, `checkIn`, `today`      |
| `unit_has_future_allocations`       | A unit that still holds stays or blocks was put out of service without `allowExistingAllocations` | `unit`, `heldAllocations` (the list) |
| `reservation_has_split_allocations` | A reservation holds a unit for part of its stay only (nothing in this API creates one)            | `reference`                          |
| `reservation_has_no_units`          | A cancelled reservation without allocations cannot be reopened                                    | `reference`                          |

An `AllocationHolder` says what holds a unit:

```ts
interface AllocationHolder {
  allocationId: string;
  kind: 'reservation' | 'block' | 'external_hold';
  unit: { id: string; code: string; name: string };
  startsOn: string;
  endsOn: string; // exclusive
  reservation: {
    id: string;
    reference: string;
    status: ReservationStatus;
    guestName: string;
  } | null;
  reason: string | null; // set for a block
  externalReference: string | null; // set for an external hold
}
```

`UnitUnavailableError.message` names the unit, the nights asked for and the holder, without the
other guest's name: `Villa 3 is not free for 1 Mar 2027 to 4 Mar 2027. Reservation SR-4M8T2X
(confirmed) holds it from 2 Mar 2027 to 5 Mar 2027. Choose another villa or change the dates.`

Handling errors in a server action:

```ts
'use server';
import { createReservation, isBookingError, summariseBookingError } from '@/lib/booking';

export async function createReservationAction(_previous: unknown, formData: FormData) {
  const admin = await requireAdmin();
  try {
    const reservation = await createReservation(readForm(formData), actorOf(admin), ipHash);
    redirect(`/admin/reservations/${reservation.id}`);
  } catch (error) {
    if (isBookingError(error)) {
      // { kind, message, fieldErrors, formErrors, code }: plain data, safe to return to the form.
      return summariseBookingError(error);
    }
    throw error; // a fault: let the error boundary and the log have it
  }
}
```

`summariseBookingError` puts the message of every non-validation error into `formErrors`, so a
form can always render `formErrors` at the top and `fieldErrors[name]` under each field.
(`redirect` throws on purpose; it is not a `BookingError` and passes through.)

`isBookingError(error)` narrows to the union of the five classes, so checking `kind` afterwards
gives the class and its fields:

```ts
if (isBookingError(error) && error.kind === 'unit_unavailable') {
  error.unit; // UnitRef | null
  error.conflicts; // AllocationHolder[]
}
```

Prefer it to `instanceof` in code that runs under `next dev`, where a module can be loaded twice
and `instanceof` then answers no for an error made by the other copy.

Errors that are **not** `BookingError`s and mean a bug or an outage: `postgres.PostgresError`
(for example `23503` when `actor.adminId` is not a row of `admin_users`), `TypeError` for a bad
`ipHash`, and connection errors.

## 5. Status machines

### Reservations

```
tentative ──▶ confirmed ──▶ checked_in ──▶ checked_out
    │             ├──▶ no_show
    └──────┬──────┘
           ▼
       cancelled ┄┄ reopenCancelledReservation ┄┄▶ tentative or confirmed
```

| From          | May become                           | Nights         |
| ------------- | ------------------------------------ | -------------- |
| `tentative`   | `confirmed`, `cancelled`             | held           |
| `confirmed`   | `checked_in`, `cancelled`, `no_show` | held           |
| `checked_in`  | `checked_out`                        | held           |
| `checked_out` | nothing                              | held (history) |
| `cancelled`   | nothing; reopen is a separate call   | released       |
| `no_show`     | nothing                              | released       |

- `setReservationStatus` accepts exactly the six moves of the table (`RESERVATION_TRANSITIONS`).
  Every other move throws `InvalidTransitionError`.
- `tentative`, `confirmed`, `checked_in` and `checked_out` hold nights: the reservation's
  allocations are active. Moving to `cancelled` or `no_show` switches them off in the same
  transaction; the rows stay as history and the nights can be booked again at once.
- `cancelled` needs a reason.
- `checked_in` and `no_show` are refused before the check-in day (`ConflictError`
  `stay_not_started`): to release a future stay, cancel it; for an early arrival, change the dates.
- The only way out of `cancelled` is `reopenCancelledReservation`, which is not in the table
  because it can fail: the reservation has to win its nights again.
- New reservations start `tentative` (default) or `confirmed`.
- Dates, units and guest numbers can change while `tentative`, `confirmed` or `checked_in`
  (`isReservationEditable`).

### Enquiries

| From        | `setEnquiryStatus` accepts                | `convertEnquiryToReservation` |
| ----------- | ----------------------------------------- | ----------------------------- |
| `new`       | `contacted`, `declined`, `spam`, `closed` | yes                           |
| `contacted` | `declined`, `spam`, `closed`              | yes                           |
| `declined`  | `contacted`, `closed`                     | no: move it to `contacted`    |
| `spam`      | `new`                                     | no                            |
| `closed`    | `contacted`                               | no: move it to `contacted`    |
| `converted` | nothing                                   | no: already converted         |

`converted` cannot be set by hand, and a converted enquiry stays converted even when its
reservation is later cancelled. An enquiry never holds nights in any status.

Both tables, with `canTransitionReservation`, `canTransitionEnquiry`, `canConvertEnquiry`,
`reservationHoldsNights` and `isReservationEditable`, are in `@/lib/booking/status` (pure), so a
client component can decide which buttons to show from the same source the server enforces.

## 6. Transactions

**Every exported function that changes something runs in its own transaction.** The change and
its audit entry are committed together or not at all. You do not need `sql.begin` for a single
call.

**To do several things atomically, use the `...InTx` variant inside `withTransaction`.** Each
changing function `x(input, actor, ipHash?)` has a twin `xInTx(tx, input, actor, ipHash?)` with the
same behaviour, the same result and the same errors, working inside the transaction you give it
(`publishRatePlan` is a shorthand; its twin is `setRatePlanPublishedInTx`):

```ts
import { createEnquiryInTx, withTransaction } from '@/lib/booking';

const enquiry = await withTransaction(async (tx) => {
  const created = await createEnquiryInTx(tx, input, actor, ipHash);
  await enqueueEnquiryNotifications(tx, created); // src/lib/notify: rows in the outbox
  return created;
});
// Committed: the enquiry, its guest, its audit entries and the outbox rows. Or none of them.
```

Rules that keep this safe:

1. **Inside the callback use only `tx`**: `...InTx` functions, and reads with `tx` as their last
   argument (`getReservation(id, tx)`). A function called without `tx` runs on another connection:
   it cannot see what the transaction has written and can wait on locks the transaction holds.
2. **No side effects in the callback except database writes.** `withTransaction` runs the callback
   again (up to three attempts in all) when PostgreSQL ends the transaction because of a deadlock;
   nothing was saved by the failed attempt. Send email after it returns, from the outbox.
3. **Keep it short.** Writers of stay allocations queue behind one another in the database (that
   is what makes simultaneous bookings safe), so a transaction that has booked something holds up
   the next booking until it ends.
4. **An `...InTx` function is all-or-nothing on its own.** It runs in a savepoint: when it throws,
   everything it did is undone and your transaction is exactly as it was before the call, still
   usable. You may catch the error and carry on:

   ```ts
   await withTransaction(async (tx) => {
     try {
       return await createReservationInTx(tx, { ...input, unitIds: [firstChoice] }, actor);
     } catch (error) {
       if (!(error instanceof UnitUnavailableError)) throw error;
       return createReservationInTx(tx, { ...input, unitIds: [secondChoice] }, actor);
     }
   });
   ```

5. `withTransaction` uses the READ COMMITTED isolation level. If you open a transaction yourself
   (`db().begin`) and pass it to `...InTx` functions, use the same level (it is PostgreSQL's
   default).

```ts
function withTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
type Tx = postgres.TransactionSql; // an open transaction
type Db = postgres.Sql | postgres.TransactionSql; // what reading functions accept as `sql`
```

### Why a booking cannot be double

A reservation holds its nights through rows of `app.stay_allocations`, written in the same
transaction as the reservation. PostgreSQL itself refuses a second active row for the same unit
and night (exclusion constraint `stay_allocations_no_overlap`, SQLSTATE `23P01`), also when two
people save at the same instant. The services do not check availability before writing, because
such a check proves nothing about the moment of the write. They write, and when the database
refuses they undo the attempt, read what is in the way and throw `UnitUnavailableError`.
`tests/db/booking/concurrency.test.ts` fires 24 simultaneous `createReservation` calls for one
villa and asserts that exactly one succeeds and 23 get `UnitUnavailableError` naming the winner.

So: `findFreeUnits`, `getUnitAvailability` and the calendar are for choosing and displaying. They
do not reserve anything, and a unit they show as free can be taken a moment later. The answer that
counts is the result of the write.

## 7. Dates (`src/lib/dates.ts`)

Pure, no time-zone traps: the arithmetic runs on whole day numbers, never on `Date`. Functions
throw `RangeError` when given something that is not a calendar date.

| Function                                                                                | Result                                                                                                                                                 |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `isValidDate(value)`                                                                    | `true` for a real `'YYYY-MM-DD'` day (so not `2027-02-30`); a type guard                                                                               |
| `parseDate(value)`                                                                      | `{ year, month, day }` or `null`                                                                                                                       |
| `assertDate(value)`                                                                     | the date, or throws                                                                                                                                    |
| `toDateString({ year, month, day })`                                                    | `'YYYY-MM-DD'`, or throws for an impossible day                                                                                                        |
| `addDays(date, days)`                                                                   | the date `days` later (earlier when negative)                                                                                                          |
| `daysBetween(from, to)`, `nightsBetween(checkIn, checkOut)`                             | whole days from the first to the second; `nightsBetween('2027-03-01', '2027-03-03')` is 2                                                              |
| `compareDates(a, b)`                                                                    | `-1`, `0`, `1`; usable with `Array.sort`                                                                                                               |
| `isBefore`, `isAfter`, `isSameDate`, `earliest`, `latest`                               | as named                                                                                                                                               |
| `isDateInRange(date, start, endExclusive)`                                              | half-open range test                                                                                                                                   |
| `rangesOverlap(startA, endA, startB, endB)`                                             | whether two half-open ranges share a night; back-to-back stays do not                                                                                  |
| `eachDate(start, endExclusive)`, `iterateDates(...)`                                    | every day of the range: for a stay, its nights. Array and generator                                                                                    |
| `weekdayOf(date)`                                                                       | `0` Sunday to `6` Saturday                                                                                                                             |
| `todayInTimeZone(timeZone?, now?)`                                                      | today at the property (`'Asia/Kolkata'` by default, through `Intl`)                                                                                    |
| `dateInTimeZone(instant, timeZone?)`                                                    | the calendar day of a `Date` in a zone                                                                                                                 |
| `formatDate(date, style?)`                                                              | `weekday` (default) `Sun 14 Feb 2027`; `medium` `14 Feb 2027`; `long` `Sunday, 14 February 2027`; `short` `14 Feb`; `weekday-short` `Sun 14 Feb`       |
| `formatDateRange(start, end)`                                                           | `Sun 14 Feb to Tue 16 Feb 2027`                                                                                                                        |
| `formatNights(n)`                                                                       | `1 night`, `3 nights`                                                                                                                                  |
| `formatDateTime(instant, timeZone?)`                                                    | `12 Nov 2026, 14:05` at the property                                                                                                                   |
| `monthOf(date)`, `isValidMonth(value)`                                                  | `'2027-02'`                                                                                                                                            |
| `firstDayOfMonth(month)`, `lastDayOfMonth(month)`                                       | as named                                                                                                                                               |
| `addMonths(month, count)`                                                               | `addMonths('2026-12', 1)` is `'2027-01'`                                                                                                               |
| `monthRange(month)`                                                                     | `{ startsOn, endsOn }` covering the month, ready for `getCalendar`                                                                                     |
| `formatMonth(month)`                                                                    | `February 2027`                                                                                                                                        |
| `monthGrid(month, { weekStartsOn? })`                                                   | whole weeks for a month view: `{ month, weekdays, weeks }`, each day `{ date, day, weekday, inMonth }`. Weeks start on Monday unless `weekStartsOn: 0` |
| `weekdayLabels(weekStartsOn?)`                                                          | column headings `{ weekday, short, long }`                                                                                                             |
| `isLeapYear(year)`, `daysInMonth(year, month)`, `toDayNumber(date)`, `fromDayNumber(n)` | building blocks                                                                                                                                        |

The display text is fixed English in Indian order (day before month), not `Intl` output, so the
server, every browser and the tests print the same characters.

```ts
const today = todayInTimeZone(); // '2026-11-12'
const checkOut = addDays(today, 2); // '2026-11-14'
formatDateRange(today, checkOut); // 'Thu 12 Nov to Sat 14 Nov 2026'
const { startsOn, endsOn } = monthRange(monthOf(today));
```

## 8. Property and channels

### `getProperty(sql?): Promise<Property>`

The one property and its settings.

```ts
interface Property {
  id: string;
  slug: string; // 'siri-homestay'
  name: string; // 'Siri Homestay'
  timezone: string; // 'Asia/Kolkata'
  currency: string; // 'INR'
  checkInTime: string | null; // 'HH:MM'; null until the owner confirms it
  checkOutTime: string | null; // 'HH:MM'; null until the owner confirms it
  minNights: number; // shortest stay a website enquiry may ask for
  maxNights: number; // longest stay a website enquiry may ask for
  bookingWindowDays: number; // how far ahead an enquiry may ask to arrive
  maxGuestsPerEnquiry: number;
  publicAvailability: boolean; // false: the site says availability is confirmed after the enquiry
  notifyEmail: string | null;
  contactPhone: string | null;
  createdAt: Date;
  updatedAt: Date;
}
```

Throws `NotFoundError` only when the base data was never seeded. While `checkInTime` or
`checkOutTime` is null, nothing may state a time.

### `updatePropertySettings(input, actor, ipHash?): Promise<Property>`

| Input field                   | Rule                                                     |
| ----------------------------- | -------------------------------------------------------- |
| `checkInTime`, `checkOutTime` | `'HH:MM'` (24-hour), or `null`/blank for "not confirmed" |
| `minNights`, `maxNights`      | whole numbers 1 to 365; `maxNights >= minNights`         |
| `bookingWindowDays`           | 1 to 1095                                                |
| `maxGuestsPerEnquiry`         | 1 to 500                                                 |
| `publicAvailability`          | boolean                                                  |
| `notifyEmail`                 | an email address, or `null`/blank to clear               |
| `contactPhone`                | a phone number, or `null`/blank to clear                 |

Only the fields given change. Throws `ValidationError` (keys as above). Audit: `property.update`.

```ts
await updatePropertySettings({ checkInTime: '13:00', checkOutTime: '11:00' }, actor);
```

### `listSourceChannels({ activeOnly? }, sql?): Promise<SourceChannel[]>`

The rows of `app.channels` for the "source" choice of a reservation form: `{ id, code, name,
kind, connectionStatus, isActive }`, direct and offline channels first. Codes: `direct_website`,
`phone`, `whatsapp`, `walk_in`, `other`, `airbnb`, `makemytrip`. Read-only. Choosing an OTA as the
source of a hand-entered reservation connects nothing; show `connectionStatus` `not_connected` as
"Not connected" and nothing else.

## 9. Villas: room types and units

Rows are switched off, never deleted. Codes cannot be changed after creation.

| Function                                                                   | Result                              | Errors                                              |
| -------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------- |
| `listRoomTypes({ publishedOnly? }, sql?)`                                  | `RoomType[]` in display order       |                                                     |
| `getRoomType(id, sql?)`                                                    | `RoomType`                          | `NotFoundError`                                     |
| `createRoomType(input, actor, ipHash?)`                                    | `RoomType` (unpublished by default) | `ValidationError` (also for a code already in use)  |
| `updateRoomType(id, input, actor, ipHash?)`                                | `RoomType`                          | `NotFoundError`, `ValidationError`                  |
| `listUnits({ roomTypeId?, status? }, sql?)`                                | `Unit[]` in display order           | `ValidationError` for a bad filter                  |
| `getUnit(id, sql?)`, `getUnitsByIds(ids, sql?)`                            | `Unit`, `Unit[]`                    | `NotFoundError` (`getUnit`)                         |
| `createUnit(input, actor, ipHash?)`                                        | `Unit`, in service                  | `ValidationError`                                   |
| `updateUnit(id, input, actor, ipHash?)`                                    | `Unit`                              | `NotFoundError`, `ValidationError`                  |
| `setUnitStatus(id, { status, allowExistingAllocations? }, actor, ipHash?)` | `{ unit, heldAllocations }`         | `NotFoundError`, `ValidationError`, `ConflictError` |

```ts
interface RoomType {
  id: string;
  propertyId: string;
  code: string; // 'villa'
  name: string;
  summary: string | null;
  baseOccupancy: number | null; // null until the owner confirms it
  maxOccupancy: number | null; // null until the owner confirms it
  isPublished: boolean;
  sortOrder: number;
  unitCount: number; // units of this type, whatever their status
  activeUnitCount: number; // units of this type in service
  createdAt: Date;
  updatedAt: Date;
}

interface Unit {
  id: string;
  propertyId: string;
  roomTypeId: string;
  roomTypeCode: string;
  roomTypeName: string;
  code: string; // 'villa-3'
  name: string; // 'Villa 3'
  status: 'active' | 'out_of_service';
  sortOrder: number;
  notes: string | null; // the owner's private notes
  createdAt: Date;
  updatedAt: Date;
}
```

Inputs:

- `createRoomType`: `{ code, name, summary?, baseOccupancy?, maxOccupancy?, isPublished?, sortOrder? }`.
  `code` is lower-case words joined by hyphens (`villa`); occupancy 1 to 100 with
  `maxOccupancy >= baseOccupancy`. `updateRoomType` takes the same fields except `code`, all optional.
- `createUnit`: `{ roomTypeId, code, name, sortOrder?, notes? }`. `updateUnit`:
  `{ name?, roomTypeId?, sortOrder?, notes? }`.

Audit: `room_type.create`, `room_type.update`, `unit.create`, `unit.update`, `unit.status`.

### Taking a unit out of service

An out-of-service unit takes no new stays or blocks (every booking function then throws
`UnitUnavailableError` with `reason: 'out_of_service'`), is never "free" in availability, and is
left out of the villas a website enquiry may ask for. It **keeps what it already holds**: nothing
is cancelled.

`setUnitStatus(id, { status: 'out_of_service' }, actor)`:

- when the unit holds nothing from today on: the status changes, `heldAllocations` is `[]`;
- when it still holds stays or blocks: throws `ConflictError` `unit_has_future_allocations` whose
  `details.heldAllocations` lists each one (`AllocationHolder[]`). Show the list and let the owner
  move or cancel them, or confirm;
- with `allowExistingAllocations: true`: the status changes anyway and the result's
  `heldAllocations` lists what the unit still holds. Those stays can be shortened, moved to another
  unit or cancelled, but not extended.

```ts
try {
  await setUnitStatus(unitId, { status: 'out_of_service' }, actor);
} catch (error) {
  if (error instanceof ConflictError && error.code === 'unit_has_future_allocations') {
    const held = error.details.heldAllocations as AllocationHolder[]; // show, then ask to confirm
  }
}
```

## 10. Guests

A guest is recognised by the **normal form** of the phone number or the email address; what was
typed is kept beside it for display.

- Phone: a number without a country code is read as Indian and becomes E.164, however it was
  written (`98765 43210`, `098765 43210`, `+91-98765-43210` all become `+919876543210`; a landline
  with its STD code likewise). A number with `+` or `00` and a country code keeps it. Anything else
  with 7 to 15 digits is compared by its digits.
- Email: trimmed and lower-cased.
- The name never identifies anyone, and a match never changes the stored name.

```ts
interface GuestInput {
  fullName: string;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
}

interface Guest {
  id: string;
  fullName: string;
  email: string | null; // as the guest gave it
  phone: string | null; // as the guest gave it
  emailNormalised: string | null; // used for matching
  phoneNormalised: string | null; // used for matching
  country: string | null;
  notes: string | null; // the owner's private notes
  createdAt: Date;
  updatedAt: Date;
}
```

`GuestInput` rules (field keys `fullName`, `email`, `phone`, `country`; inside an enquiry or a
reservation they are `guest.fullName` and so on): name 2 to 120 characters; a valid email if given;
a phone number of 7 to 15 digits with only `+ ( ) - .` and spaces if given; **at least one of
phone and email** (reported under `phone`).

### `findOrCreateGuest(input, actor, ipHash?, { match? }): Promise<FindOrCreateGuestResult>`

Returns `{ guest, created, matchedOn: 'phone' | 'email' | 'both' | null, filled }`.

| `match`   | Default for       | Behaviour                                                                                                                                                                                    |
| --------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'merge'` | `admin`, `system` | Reuses the record that matches the phone, or failing that the email. Fills in whichever of phone, email and country the record lacks (`filled`). Never overwrites a stored value             |
| `'exact'` | `public`          | Reuses a record only when it holds **exactly the identifiers given**: the same phone number or none, the same email address or none. Never changes the record. Otherwise creates a new guest |

The strict rule for visitors is deliberate. Someone who knows another guest's phone number must
not be able to attach their own email address to that guest's record through the public form, and
an enquiry must never be filed under a record that holds contact details its sender did not give
(an acknowledgement would go to an address they never typed). The cost is a duplicate guest now
and then, for instance when someone the owner knows by phone only enquires with an email address
as well; the owner's own lookups (`merge`) still find them.

Even so, **never show a guest record back to a visitor.** `createEnquiry` returns the full
`EnquiryDetail` for the server's use (queueing notifications); the confirmation page shows the
reference and, at most, what the visitor typed.

Safe under concurrency: many simultaneous calls with the same details create one guest.
You rarely call it directly: `createEnquiry` and `createReservation` (with `guest`) do.
Throws `ValidationError`. Audit: `guest.create`, or `guest.update` when fields were filled in.

### Other functions

| Function                                          | Result                                                                                                                                                                 | Errors                             |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `getGuest(id, sql?)`                              | `Guest`                                                                                                                                                                | `NotFoundError`                    |
| `updateGuest(id, input, actor, ipHash?)`          | `Guest`. Input `{ fullName?, email?, phone?, country?, notes? }`; a guest must keep phone or email                                                                     | `NotFoundError`, `ValidationError` |
| `listGuests({ search?, page?, pageSize? }, sql?)` | `Page<GuestListItem>` by name; each with `enquiryCount`, `reservationCount`, `lastStayCheckIn`. `search` matches name, email, phone (digits in any spacing). One query |                                    |
| `getGuestHistory(id, sql?)`                       | `{ guest, enquiries: EnquiryListItem[], reservations: ReservationListItem[] }` (newest first)                                                                          | `NotFoundError`                    |

```ts
const page = await listGuests({ search: '98765', page: 1 });
const { guest, reservations } = await getGuestHistory(page.items[0].id);
```

## 11. Availability and the calendar

All of these read active rows of `app.stay_allocations` and nothing else. A range is
`{ startsOn, endsOn }` with an exclusive end. They throw `ValidationError` for an invalid range
(keys `startsOn`, `endsOn`).

| Function                                                                | Result                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `findFreeUnits(range, roomTypeId?, sql?)`                               | `Unit[]`: in service and held on no night of the range. One query                                                                                                                                                                    |
| `getUnitAvailability(range, { roomTypeId?, unitIds? }, sql?)`           | `UnitAvailability[]`, one per unit: `{ unit, isFree, holders }`. `holders` lists what holds it (reservation reference, status and guest name, or block reason) with dates. Out-of-service units are listed and never free. One query |
| `countFreeUnitsPerNight(range, { roomTypeId? }, sql?)`                  | `NightAvailability[]`, one per night: `{ date, sellableUnits, takenUnits, freeUnits }`. At most 400 days. One query                                                                                                                  |
| `getCalendar(range, { roomTypeId? }, sql?)`                             | `CalendarGrid`: units by days. At most 400 days. **One query** for the whole grid                                                                                                                                                    |
| `findFirstConflict(unitIds, range, { excludeReservationId? }, sql?)`    | The first `AllocationHolder` in the way, or `null`. For a hint before saving                                                                                                                                                         |
| `findHolders({ unitIds?, range?, from?, excludeReservationId? }, sql?)` | Every matching `AllocationHolder`, earliest first. `from` means "still holds a night on or after this day"                                                                                                                           |

`sellableUnits` counts units in service; `takenUnits` counts units held that night (whatever
their status); `freeUnits` counts units in service that nothing holds.

```ts
interface CalendarGrid {
  startsOn: string;
  endsOn: string;
  days: string[]; // every day of the grid
  rows: CalendarRow[]; // one per unit, in display order
  freeUnitsByDay: number[]; // same order as days
}

interface CalendarRow {
  unit: {
    id: string;
    code: string;
    name: string;
    status: 'active' | 'out_of_service';
    roomTypeId: string;
    roomTypeName: string;
  };
  cells: CalendarCell[]; // one per day
  allocations: CalendarAllocation[]; // what touches the grid, earliest first
}

interface CalendarCell {
  date: string;
  state: 'free' | 'reservation' | 'block' | 'external_hold';
  allocationIndex: number | null; // index into the row's allocations; null when free
  isStart: boolean; // first night of the allocation
  isEnd: boolean; // last night of the allocation
}

interface CalendarAllocation extends AllocationHolder {
  visibleFrom: string; // the part inside the grid: first night shown
  visibleTo: string; // exclusive end of the part shown
}
```

A cell is the **night that starts on its day**. A guest who checks out on the 13th does not
occupy the cell of the 13th, so a stay ending and another starting on the same day sit side by
side. `isStart` and `isEnd` are false where an allocation runs past the edge of the grid, so a
bar can be drawn open-ended there.

```ts
const grid = await getCalendar(monthRange('2027-02'));
for (const row of grid.rows) {
  for (const cell of row.cells) {
    const holder = cell.allocationIndex === null ? null : row.allocations[cell.allocationIndex];
    // holder?.reservation?.reference, holder?.reason, cell.state ...
  }
}

const free = await findFreeUnits({ startsOn: '2027-03-01', endsOn: '2027-03-04' });
```

For the public site: these functions may feed a public hint only while
`Property.publicAvailability` is true. Remember section 6: a free unit is not a promise.

## 12. Enquiries

### `createEnquiry(input, actor, ipHash?): Promise<EnquiryDetail>`

Saves a request from the website. Status `new`. Never holds nights.

| Input field      | Rule                                                                                                                  | Error key                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `guest`          | `GuestInput` (section 10)                                                                                             | `guest.fullName`, `guest.email`, `guest.phone`, `guest.country` |
| `checkIn`        | a date; today or later; no later than today + `bookingWindowDays`                                                     | `checkIn`                                                       |
| `checkOut`       | a date after `checkIn`; nights between `minNights` and `maxNights`                                                    | `checkOut`                                                      |
| `adults`         | whole number, at least 1; adults + children at most `maxGuestsPerEnquiry`                                             | `adults`                                                        |
| `children`       | optional, default 0                                                                                                   | `children`                                                      |
| `unitsRequested` | optional, default 1; from 1 to the number of units in service (of the room type, if one is given), never more than 20 | `unitsRequested`                                                |
| `roomTypeId`     | optional; must exist, and be published when the actor is `public`                                                     | `roomTypeId`                                                    |
| `preferredRoom`  | optional room-journey slug (`timber-room`): lower-case words joined by hyphens, at most 64 characters. A hint only    | `preferredRoom`                                                 |
| `message`        | optional, at most 2000 characters                                                                                     | `message`                                                       |
| `consent`        | must be `true`                                                                                                        | `consent`                                                       |
| `channelCode`    | optional, default `direct_website`                                                                                    | `channelCode`                                                   |
| `userAgent`      | optional; cut to 400 characters                                                                                       |                                                                 |

"Today" is today at the property. The limits come from `getProperty()`; a form can show the same
messages early with `checkEnquiryStay` (section 18). Whether the dates are free plays no part: an
enquiry is accepted even when every villa is taken, and the owner answers it.

Stored with the enquiry: the consent time (now), `ipHash`, `userAgent`. The guest is found or
created with the strict `exact` rule when the actor is `public`.

Throws `ValidationError`. Audit: `enquiry.create` (and `guest.create` for a new guest).

```ts
// In the enquiry form's server action, after the honeypot, fill-time and rate-limit checks:
const enquiry = await withTransaction(async (tx) => {
  const created = await createEnquiryInTx(
    tx,
    {
      guest: { fullName, email, phone },
      checkIn,
      checkOut,
      adults: Number(formData.get('adults')),
      children: Number(formData.get('children') || 0),
      unitsRequested: Number(formData.get('villas') || 1),
      preferredRoom,
      message,
      consent: formData.get('consent') === 'on',
      userAgent: requestHeaders.get('user-agent'),
    },
    { kind: 'public', label: 'Website visitor' },
    ipHash,
  );
  await enqueueEnquiryNotifications(tx, created);
  return created;
});
redirect(`/enquire/sent?ref=${enquiry.reference}`); // 'SH-7K3Q9D'
```

### Reading

| Function                                 | Result                                                                                                                                                                                                                                                     | Errors                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `listEnquiries(filter, sql?)`            | `Page<EnquiryListItem>`, newest first. Filter: `status` (one or several), `search` (reference, message, guest name, email, phone), `guestId`, `checkInFrom`, `checkInTo` (exclusive), `receivedFrom`, `receivedTo` (`Date`), `page`, `pageSize`. One query | `ValidationError` for a bad filter |
| `countEnquiriesByStatus(sql?)`           | `Record<EnquiryStatus, number>`, every status present                                                                                                                                                                                                      |                                    |
| `getEnquiry(id, sql?)`                   | `EnquiryDetail`                                                                                                                                                                                                                                            | `NotFoundError`                    |
| `getEnquiryByReference(reference, sql?)` | `EnquiryDetail`; accepts `sh 7k3q9d`, `SH7K3Q9D`                                                                                                                                                                                                           | `NotFoundError`                    |

```ts
interface Enquiry {
  id: string;
  reference: string; // 'SH-7K3Q9D'
  propertyId: string;
  guestId: string;
  roomTypeId: string | null;
  preferredRoom: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  unitsRequested: number;
  message: string | null;
  status: 'new' | 'contacted' | 'converted' | 'declined' | 'spam' | 'closed';
  consentAt: Date;
  userAgent: string | null;
  handledBy: string | null; // dashboard user who last changed the status
  handledAt: Date | null;
  internalNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface EnquiryListItem extends Enquiry {
  guest: { id: string; fullName: string; email: string | null; phone: string | null };
  channel: { id: string; code: string; name: string; kind: 'direct' | 'offline' | 'ota' };
  reservation: { id: string; reference: string; status: ReservationStatus } | null; // made from it
}

interface EnquiryDetail extends Enquiry {
  guest: Guest;
  channel: EnquiryListItem['channel'];
  roomType: { id: string; code: string; name: string } | null;
  reservation: EnquiryListItem['reservation'];
  handledByName: string | null;
  auditTrail: AuditTrailEntry[]; // newest first
}
```

`ipHash` is stored but not returned: nothing in the dashboard needs it.

### Changing

| Function                                                 | Result                     | Errors                                                                               |
| -------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `setEnquiryStatus(id, status, actor, ipHash?)`           | `EnquiryDetail`            | `NotFoundError`, `ValidationError`, `InvalidTransitionError` (section 5)             |
| `addEnquiryNote(id, note, actor, ipHash?)`               | `EnquiryDetail`            | `NotFoundError`, `ValidationError` (key `note`; 1 to 2000 characters)                |
| `convertEnquiryToReservation(id, input, actor, ipHash?)` | `{ enquiry, reservation }` | `NotFoundError`, `ValidationError`, `InvalidTransitionError`, `UnitUnavailableError` |

- `setEnquiryStatus` records the dashboard user as `handledBy` and the time as `handledAt`.
- `addEnquiryNote` appends a line to `internalNotes`, stamped with the time at the property and
  `actor.label`: `12 Nov 2026, 14:05, Ganesh: Phoned back, no answer.` Earlier lines are kept.
  The notes are never shown to the guest.

### `convertEnquiryToReservation(enquiryId, input, actor, ipHash?)`

```ts
interface ConvertEnquiryInput {
  unitIds: string[]; // the villas the owner assigns: 1 to 20, no repeats
  status: 'tentative' | 'confirmed';
  quotedTotalMinor?: number | null; // paise
  notes?: string | null;
  checkIn?: string; // leave out to use the enquiry's dates
  checkOut?: string;
  adults?: number; // leave out to use the enquiry's numbers
  children?: number;
}
```

Creates the reservation (guest and source channel taken from the enquiry) and marks the enquiry
`converted`: both or neither. Only a `new` or `contacted` enquiry can be converted, and only once;
two people pressing the button together get one reservation and one `InvalidTransitionError`.
If a unit is not free the enquiry keeps its status and `UnitUnavailableError` says why. The number
of units need not match `unitsRequested`, and the dates may differ from what the guest first
asked for: the enquiry itself keeps the original request.

Audit: `reservation.create` on the reservation and `enquiry.convert` on the enquiry.

```ts
const free = await findFreeUnits({ startsOn: enquiry.checkIn, endsOn: enquiry.checkOut });
const { reservation } = await convertEnquiryToReservation(
  enquiry.id,
  { unitIds: [free[0].id], status: 'confirmed', quotedTotalMinor: 1_200_000 },
  actor,
);
```

## 13. Reservations

### `createReservation(input, actor, ipHash?): Promise<ReservationDetail>`

| Input field         | Rule                                                                                                                                                            | Error key           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `guestId`           | an existing guest. Give this **or** `guest`                                                                                                                     | `guestId`, `guest`  |
| `guest`             | `GuestInput`: found by phone or email (rule `merge` for a dashboard user) or created                                                                            | `guest.…`           |
| `unitIds`           | 1 to 20 unit ids, no repeats, all existing. Each is held for the whole stay                                                                                     | `unitIds`           |
| `checkIn`           | a date. Past dates are accepted (a walk-in is recorded the next morning); not before 2000, not more than three years ahead                                      | `checkIn`           |
| `checkOut`          | after `checkIn`, at most 365 nights                                                                                                                             | `checkOut`          |
| `adults`            | at least 1                                                                                                                                                      | `adults`            |
| `children`          | optional, default 0                                                                                                                                             | `children`          |
| `channelCode`       | required: an active channel code (`listSourceChannels`)                                                                                                         | `channelCode`       |
| `externalReference` | optional: the booking's identifier on the source channel. Unique within the channel                                                                             | `externalReference` |
| `externalPayload`   | optional: the source channel's own record of the booking, any JSON value up to 200,000 characters as text. For imports; leave out for a booking entered by hand | `externalPayload`   |
| `status`            | optional: `'tentative'` (default) or `'confirmed'`                                                                                                              | `status`            |
| `quotedTotalMinor`  | optional, paise, 0 or more                                                                                                                                      | `quotedTotalMinor`  |
| `paymentStatus`     | optional: `not_requested` (default), `pending`, `paid`, `refunded`                                                                                              | `paymentStatus`     |
| `notes`             | optional, at most 4000 characters                                                                                                                               | `notes`             |

The enquiry limits (`minNights`, booking window, ...) do **not** apply: they are for the website,
and the owner can enter any reasonable stay.

Writes the reservation, one allocation per unit and the audit entry, all or nothing. If any unit
is held on any of the nights by a reservation, a block or an external hold, or is out of service,
nothing is saved (not even a newly typed guest) and `UnitUnavailableError` reports it.

Throws `ValidationError`, `UnitUnavailableError`. Audit: `reservation.create` (and `guest.create`
or `guest.update` when a guest was created or completed).

```ts
const reservation = await createReservation(
  {
    guest: { fullName: 'Test Guest One', phone: '+91 00000 00001' },
    unitIds: [villa1.id, villa2.id],
    checkIn: '2027-03-01',
    checkOut: '2027-03-04',
    adults: 4,
    channelCode: 'phone',
    status: 'confirmed',
  },
  actor,
  ipHash,
);
reservation.reference; // 'SR-4M8T2X'
```

### Reading

| Function                                                                   | Result                                                                                                                                                                            | Errors                             |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `listReservations(filter, sql?)`                                           | `Page<ReservationListItem>`. One query per page                                                                                                                                   | `ValidationError` for a bad filter |
| `getReservation(id, sql?)`                                                 | `ReservationDetail`                                                                                                                                                               | `NotFoundError`                    |
| `getReservationByReference(reference, sql?)`                               | `ReservationDetail`; accepts `sr 4m8t2x`                                                                                                                                          | `NotFoundError`                    |
| `findReservationByExternalReference(channelCode, externalReference, sql?)` | `ReservationDetail` or `null`: the reservation that records a booking made on a channel, by the channel's own identifier. The lookup an import needs before it creates or updates | `ValidationError`                  |
| `listArrivals(date, sql?)`                                                 | `ReservationListItem[]`: stays that begin on `date` and hold their nights                                                                                                         | `ValidationError`                  |
| `listDepartures(date, sql?)`                                               | `ReservationListItem[]`: stays that end on `date` and hold their nights                                                                                                           | `ValidationError`                  |

`listReservations` filter:

| Field               | Meaning                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `status`            | one status or an array                                                                                          |
| `from`, `to`        | stays that hold at least one night in the half-open range; either end may be left out                           |
| `channelCode`       | source channel                                                                                                  |
| `search`            | reference (also typed without the hyphen), external reference, guest name, email, phone (digits in any spacing) |
| `guestId`, `unitId` | as named                                                                                                        |
| `order`             | `check_in_asc` (default), `check_in_desc`, `created_desc`                                                       |
| `page`, `pageSize`  | paging                                                                                                          |

```ts
interface Reservation {
  id: string;
  reference: string; // 'SR-4M8T2X'
  propertyId: string;
  guestId: string;
  enquiryId: string | null;
  status: 'tentative' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show';
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  externalReference: string | null;
  quotedTotalMinor: number | null;
  currency: string;
  paymentStatus: 'not_requested' | 'pending' | 'paid' | 'refunded';
  notes: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdBy: string | null; // dashboard user id
  createdAt: Date;
  updatedAt: Date;
}

interface ReservationListItem extends Reservation {
  guest: { id: string; fullName: string; email: string | null; phone: string | null };
  channel: { id: string; code: string; name: string; kind: 'direct' | 'offline' | 'ota' };
  units: { id: string; code: string; name: string }[]; // also listed once cancelled
}

interface ReservationDetail extends Reservation {
  guest: Guest;
  channel: ReservationListItem['channel'];
  units: ReservationListItem['units'];
  allocations: {
    id: string;
    unit: { id: string; code: string; name: string };
    startsOn: string;
    endsOn: string;
    isActive: boolean; // false: the nights are released
  }[];
  enquiry: { id: string; reference: string; status: EnquiryStatus } | null;
  externalPayload: unknown; // the source channel's record, as received; null when entered by hand
  auditTrail: AuditTrailEntry[]; // newest first
}

interface AuditTrailEntry {
  id: string;
  at: Date;
  actorAdminId: string | null;
  actorLabel: string;
  action: string; // 'reservation.create', ...
  summary: string; // one plain sentence
  before: unknown;
  after: unknown;
}
```

### Changing

All of these return the fresh `ReservationDetail` and throw `NotFoundError` for an unknown id.

| Function                                                                                                                           | What it does                                                                    | Other errors                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `changeReservationDates(id, { checkIn, checkOut }, actor, ipHash?)`                                                                | Moves the stay, keeping its units                                               | `ValidationError`, `ConflictError` (`reservation_not_editable`), `UnitUnavailableError` |
| `changeReservationUnits(id, { unitIds }, actor, ipHash?)`                                                                          | Gives the stay exactly these units for the same dates                           | the same three                                                                          |
| `setReservationStatus(id, { status, reason? }, actor, ipHash?)`                                                                    | A status move of section 5                                                      | `ValidationError`, `InvalidTransitionError`, `ConflictError` (`stay_not_started`)       |
| `cancelReservation(id, { reason }, actor, ipHash?)`                                                                                | `tentative` or `confirmed` to `cancelled`; releases the nights                  | `ValidationError` (no reason), `InvalidTransitionError`                                 |
| `reopenCancelledReservation(id, { status? }, actor, ipHash?)`                                                                      | `cancelled` back to `tentative` (default) or `confirmed`, if it wins its nights | `InvalidTransitionError` (not cancelled), `UnitUnavailableError`, `ConflictError`       |
| `recordReservationPayment(id, { paymentStatus?, quotedTotalMinor? }, actor, ipHash?)`                                              | Records the quote and whether the guest has paid. Any status                    | `ValidationError`                                                                       |
| `updateReservationDetails(id, { adults?, children?, notes?, externalReference?, externalPayload?, channelCode? }, actor, ipHash?)` | Guest numbers, notes, source, external reference and payload                    | `ValidationError`                                                                       |

Behaviour worth knowing:

- **Changing dates.** Every unit of the stay must be free for the new nights; the stay's own
  current nights do not count against it, so shifting by a day or extending works. When any unit
  collides, **nothing changes**: same dates, same allocations, no audit entry, and
  `UnitUnavailableError` names the unit and the holder. Ending on the day the next stay begins is
  fine.
- **Changing units.** `unitIds` is the complete new set. Units no longer listed are released, new
  ones are held, all or nothing. A unit the stay already holds may be out of service; a unit being
  added may not.
- **Cancelling.** The reason is required and kept in `cancellationReason`. The allocations are
  switched off; the units stay listed on the reservation.
- **Reopening.** Clears `cancelledAt` and `cancellationReason` and switches the allocations back
  on. If anything now holds one of those nights (or a unit went out of service), the reservation
  stays cancelled exactly as it was and `UnitUnavailableError` says what is in the way. Check the
  user's role before calling (section 3).
- **No-show** releases the nights like a cancellation, has no `cancelledAt`, and cannot be
  reopened.

```ts
try {
  await changeReservationDates(id, { checkIn: '2027-03-02', checkOut: '2027-03-05' }, actor);
} catch (error) {
  if (error instanceof UnitUnavailableError) {
    error.unit?.name; // 'Villa 2'
    error.conflict?.reservation?.reference; // 'SR-9P2K4W', or error.conflict?.reason for a block
    error.conflictingDates; // { startsOn, endsOn } of the holder
  }
}

await cancelReservation(id, { reason: 'Guest fell ill' }, actor);
await reopenCancelledReservation(id, { status: 'confirmed' }, actor); // may throw UnitUnavailableError
```

Audit: `reservation.dates`, `reservation.units`, `reservation.status`, `reservation.cancel`,
`reservation.reopen`, `reservation.payment`, `reservation.update`.

## 14. Blocks

A block closes nights on a unit (maintenance, family use). It takes part in the same overlap rule
as reservations, in both directions.

| Function                                                             | Result                                            | Errors                                    |
| -------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------- |
| `createBlock({ unitIds, startsOn, endsOn, reason }, actor, ipHash?)` | `Block[]`, one per unit, all or nothing           | `ValidationError`, `UnitUnavailableError` |
| `removeBlock(blockId, actor, ipHash?)`                               | `Block` with `isActive: false`                    | `NotFoundError`                           |
| `listBlocks({ range?, unitId?, includeRemoved? }, sql?)`             | `Block[]`, earliest first; active ones by default |                                           |
| `getBlock(blockId, sql?)`                                            | `Block`                                           | `NotFoundError`                           |

```ts
interface Block {
  id: string;
  unit: { id: string; code: string; name: string };
  startsOn: string;
  endsOn: string; // exclusive: the day the unit is free again
  nights: number;
  reason: string;
  isActive: boolean; // false once removed; the row is kept as history
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}
```

`reason` is required (1 to 200 characters) and is what the calendar shows. `endsOn` must be after
`startsOn`, at most 731 nights. A block over a reservation, over another block, or on an
out-of-service unit throws `UnitUnavailableError`; a reservation over a block gets the same error
with `conflict.kind === 'block'` and `conflict.reason`. Removing a block frees its nights at once.

```ts
const [block] = await createBlock(
  { unitIds: [villa5.id], startsOn: '2027-06-10', endsOn: '2027-06-14', reason: 'Roof repairs' },
  actor,
);
await removeBlock(block.id, actor);
```

Audit: `block.create` (one entry per unit blocked), `block.remove`.

## 15. Rate plans

Tariffs the owner keeps for reference and quoting. New plans are drafts. Publishing is the
owner's statement that the figure is current; it does not put a price on the public site, which
shows none in Phase 1. The two seeded plans are 2022 figures and stay unpublished until the owner
confirms them.

| Function                                               | Result                                              | Errors                             |
| ------------------------------------------------------ | --------------------------------------------------- | ---------------------------------- |
| `listRatePlans({ publishedOnly?, roomTypeId? }, sql?)` | `RatePlan[]`, published first, then by name         |                                    |
| `getRatePlan(id, sql?)`                                | `RatePlan`                                          | `NotFoundError`                    |
| `createRatePlan(input, actor, ipHash?)`                | `RatePlan`, unpublished                             | `ValidationError`                  |
| `updateRatePlan(id, input, actor, ipHash?)`            | `RatePlan`                                          | `NotFoundError`, `ValidationError` |
| `setRatePlanPublished(id, published, actor, ipHash?)`  | `RatePlan`                                          | `NotFoundError`                    |
| `publishRatePlan(id, actor, ipHash?)`                  | shorthand for `setRatePlanPublished(id, true, ...)` | `NotFoundError`                    |

Input: `{ name, basis: 'per_person_per_night' | 'per_unit_per_night', amountMinor, roomTypeId?,
includes?, conditions?, sourceNote?, validFrom?, validTo? }`. `amountMinor` is paise (0 or more);
the currency is the property's. `validTo` is the **last day** the rate applies, inclusive (the one
inclusive end date in the system), and may not be before `validFrom`. `updateRatePlan` takes any
subset; `null` clears an optional field.

Audit: `rate_plan.create`, `rate_plan.update`, `rate_plan.publish`, `rate_plan.unpublish`.

## 16. Dashboard

### `getDashboardSummary({ today?, upcomingLimit? }, sql?): Promise<DashboardSummary>`

```ts
interface DashboardSummary {
  today: string; // the day reported on: today at the property by default
  newEnquiries: number; // enquiries in status 'new'
  arrivals: ReservationListItem[]; // stays that begin today and hold their nights
  departures: ReservationListItem[]; // stays that end today and hold their nights
  inHouse: { reservations: number; units: number; guests: number }; // status 'checked_in'
  tentativeReservations: number; // tentative stays that are not over yet
  occupancy: NightAvailability[]; // 14 nights from tonight
  upcoming: ReservationListItem[]; // tentative and confirmed stays that begin after today
}
```

Five queries, run side by side, read at the moment of asking (plus one small query for the
property's time zone when `today` is not given). `inHouse` follows the status the
owner sets, so it is only as current as the check-ins recorded; `occupancy` comes from the
allocations and therefore also counts tentative and confirmed stays, blocks and external holds.
An arrival that has been checked in stays in `arrivals` with its new status.

## 17. References

Enquiries are `SH-` and reservations `SR-` followed by six characters from
`23456789ABCDEFGHJKMNPQRSTVWXYZ`: no `0`/`O`, no `1`/`I`/`L`, no `U`. Random (`node:crypto`), about
729 million of each kind; uniqueness is enforced by the database, and creation retries with a new
reference when one is taken.

| Function                    | Result                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `isReference(value, kind?)` | whether the text has the shape of a reference (`kind`: `'enquiry'` or `'reservation'`) |
| `normaliseReference(text)`  | `'sh 7k3q9d'` and `'SH7K3Q9D'` become `'SH-7K3Q9D'`; `null` when it cannot be one      |
| `referenceKind(reference)`  | `'enquiry'`, `'reservation'` or `null`: which list to look in                          |
| `generateReference(kind)`   | a new random reference (creation functions call it for you)                            |

A search box can route a typed reference directly:

```ts
const reference = normaliseReference(query);
if (reference && referenceKind(reference) === 'reservation') {
  const reservation = await getReservationByReference(reference);
}
```

## 18. Pure helpers

Usable in client components (import from the module named, not from `@/lib/booking`).

**`@/lib/booking/rules`**

| Export                                                                                                                                                   | Use                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkEnquiryStay(stay, limits, context)`                                                                                                                | The enquiry rules as a function: `stay` `{ checkIn, checkOut, adults, children, unitsRequested }`, `limits` (a `Property` fits), `context` `{ today, requestableUnits }`. Returns messages by field, empty when acceptable. The same messages `createEnquiry` throws |
| `latestEnquiryCheckIn(today, limits)`                                                                                                                    | The last day an enquiry may ask to arrive: the `max` of a date input                                                                                                                                                                                                 |
| `checkReservationDates(stay, today)`, `checkBlockDates(range)`                                                                                           | The date rules of `createReservation` and `createBlock`                                                                                                                                                                                                              |
| `MAX_UNITS_PER_REQUEST` (20), `MAX_RESERVATION_NIGHTS` (365), `MAX_BLOCK_NIGHTS` (731), `MAX_RESERVATION_DAYS_AHEAD` (1095), `EARLIEST_RESERVATION_DATE` | the limits                                                                                                                                                                                                                                                           |

**`@/lib/booking/contact`**: `normalisePhone(raw)`, `normaliseEmail(raw)`, `isPlausiblePhone(raw)`,
`digitsOf(text)`. `normalisePhone` returns E.164 with a leading `+` when it could tell the
country, digits only when it could not, and `null` when there is no usable number: build `tel:`
or WhatsApp links only from a value that starts with `+`.

**`@/lib/booking/validation`**: `guestInputSchema` (Zod) and the building blocks the services use
(`requiredText`, `optionalText`, `calendarDate`, `wholeNumber`, `recordId`, ...); `parseInput(schema,
input)` parses or throws a `ValidationError`; `issuesToFieldErrors(issues)` turns Zod issues into
`{ fieldErrors, formErrors }` with dotted paths. Use them when a form needs its own schema that
reports errors in the same shape.

**`@/lib/booking/types`**: besides the interfaces, the status lists as constants for building
filters and menus: `ENQUIRY_STATUSES`, `RESERVATION_STATUSES`, `PAYMENT_STATUSES`,
`UNIT_STATUSES`, `ALLOCATION_KINDS`, `RATE_BASES`.

## 19. Audit entries written

Every change writes `app.audit_log` in the same transaction: `actor_label`, `actor_admin_id` (for
an admin actor), `ip_hash`, one plain sentence in `summary`, and the changed fields in `before`
and `after` (camelCase keys). A refused change writes nothing.

| `action`                                                                           | `entity_type` | Written by                                                                        |
| ---------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------- |
| `property.update`                                                                  | `property`    | `updatePropertySettings`                                                          |
| `room_type.create`, `room_type.update`                                             | `room_type`   | `createRoomType`, `updateRoomType`                                                |
| `unit.create`, `unit.update`, `unit.status`                                        | `unit`        | `createUnit`, `updateUnit`, `setUnitStatus`                                       |
| `guest.create`, `guest.update`                                                     | `guest`       | `findOrCreateGuest` (also inside enquiry and reservation creation), `updateGuest` |
| `enquiry.create`                                                                   | `enquiry`     | `createEnquiry`                                                                   |
| `enquiry.status`, `enquiry.note`                                                   | `enquiry`     | `setEnquiryStatus`, `addEnquiryNote`                                              |
| `enquiry.convert`                                                                  | `enquiry`     | `convertEnquiryToReservation`                                                     |
| `reservation.create`                                                               | `reservation` | `createReservation`, `convertEnquiryToReservation`                                |
| `reservation.dates`, `reservation.units`                                           | `reservation` | `changeReservationDates`, `changeReservationUnits`                                |
| `reservation.status`, `reservation.cancel`                                         | `reservation` | `setReservationStatus`, `cancelReservation`                                       |
| `reservation.reopen`                                                               | `reservation` | `reopenCancelledReservation`                                                      |
| `reservation.payment`, `reservation.update`                                        | `reservation` | `recordReservationPayment`, `updateReservationDetails`                            |
| `block.create`, `block.remove`                                                     | `block`       | `createBlock` (one per unit), `removeBlock`                                       |
| `rate_plan.create`, `rate_plan.update`, `rate_plan.publish`, `rate_plan.unpublish` | `rate_plan`   | the rate plan functions                                                           |

`entity_id` is the record's id. `getReservation` and `getEnquiry` return the record's own entries
as `auditTrail`. Sign-in events are written by `src/lib/auth`, not here. There is no function here
that lists the whole log: the audit page needs its own query on `app.audit_log`.

## 20. Demo data and tests

`db/seed/seed-demo.ts` exports `seedDemoData(sql): Promise<DemoSeedResult>`, **for automated tests
only**. It adds nine plainly fictional guests ("Test Guest One", `test.guest.one@example.com`,
`+91 00000 00001`, ...), one enquiry in each status, eight reservations covering every status
(a guest in house, a departure and an arrival today on the same villa, a tentative two-villa stay,
a stay made from an enquiry, a cancelled stay, a no-show, a hand-entered MakeMyTrip booking) and
two blocks. All dates are relative to the day it runs. Everything is created through the services
above, in one transaction, so it is consistent with every rule. The result names each record:
`demo.reservations.checkedIn.id`, `demo.enquiries.new.reference`, `demo.blocks[0].unitCode`.

It needs the base data and an empty calendar, refuses to run twice, and is all-or-nothing.

It imports the server-only services. Vitest resolves that marker already. A plain `tsx` script
that imports it (or any other module under `src/lib` that touches the database) must be started
with Node's `react-server` condition:

```
npx tsx --conditions=react-server path/to/script.ts
```

Tests:

| Command                                            | What runs                                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npx vitest run --project unit tests/unit/booking` | Dates, references, status tables, contact normalisation, rules, errors: no database                      |
| `npx vitest run --project db tests/db/booking`     | The services against a real PostgreSQL started for the run (port 54342; set `TEST_DB_PORT` to change it) |
| `npm run test`                                     | Everything                                                                                               |

Each database test file empties the booking tables before it starts (`tests/db/booking/helpers.ts`),
so the files run in any order.
