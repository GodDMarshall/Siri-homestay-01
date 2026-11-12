# The enquiry flow

How a guest's enquiry travels from the form at `/enquire` to the owner's dashboard: what is
collected and where it is kept, what protects the form, what the guest sees in every case, how
the optional availability hint is switched on, and what happens to the email notices when no
mail server is configured.

It is an **enquiry, not a booking**. Nothing here takes money, holds a night or promises that a
date is free (`docs/ARCHITECTURE.md`, rules 2 and 3). The owner answers every enquiry and assigns
the villas.

Contents: [1 Where the code is](#1-where-the-code-is) · [2 What is collected](#2-what-is-collected-and-where-it-is-stored) ·
[3 The path of a form](#3-the-path-of-a-form) · [4 Robot checks](#4-robot-checks) ·
[5 Rate limits](#5-rate-limits) · [6 What the guest sees](#6-what-the-guest-sees-in-each-case) ·
[7 The availability hint](#7-the-availability-hint) · [8 Email notices](#8-email-notices) ·
[9 Limits the owner can change](#9-limits-the-owner-can-change) · [10 Tests](#10-tests) ·
[11 Before going live](#11-before-going-live)

## 1. Where the code is

| Path                                   | What it holds                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/app/(site)/enquire/page.tsx`      | The page: the form, what happens next, the phone numbers, what the homestay confirms in its reply   |
| `src/app/(site)/enquire/sent/page.tsx` | The confirmation page. It prints the reference from the address and reads nothing from the database |
| `src/app/api/availability/route.ts`    | `GET /api/availability`: the optional hint (section 7)                                              |
| `src/components/booking/`              | The form (`enquiry-form.tsx`), its date fields, its summary of problems, the room note, the steps   |
| `src/lib/enquiry/constants.ts`         | Field names, ids and labels; the bounds the inputs offer                                            |
| `src/lib/enquiry/values.ts`            | The form as text, as the visitor typed it                                                           |
| `src/lib/enquiry/schema.ts`            | The Zod schema, `parseEnquiryForm`, `readEnquiryForm`                                               |
| `src/lib/enquiry/spam-guard.ts`        | The honeypot rule and the signed form token                                                         |
| `src/lib/enquiry/throttle.ts`          | The rate limits, with their numbers                                                                 |
| `src/lib/enquiry/submit.ts`            | `submitEnquiry`: the whole job as a plain function, with no Next.js in it                           |
| `src/lib/enquiry/actions.ts`           | `sendEnquiry`, the Server Action: a thin wrapper around `submitEnquiry`                             |
| `src/lib/enquiry/form-state.ts`        | What the action returns to the form; the email draft for the "not saved" case                       |
| `src/lib/enquiry/availability-hint.ts` | `availabilityHint`: the logic behind the route                                                      |

The words of the page come from `src/content` (`roomEnquiryNote`, `enquiryConsentText`,
`beforeYouBookIntro` and `beforeYouBook`, the estate fact about the five villas, the room titles,
and the phone numbers and the email address in `site.ts`). Labels, hints, error messages and the steps under "What
happens next" are interface wording and live with the components.

## 2. What is collected, and where it is stored

| On the form                         | Rule                                                                                      | Stored in                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Your name                           | Needed. 2 to 120 characters                                                               | `app.guests.full_name`                                                  |
| Phone number                        | Needed. 7 to 15 digits, with `+ ( ) - .` and spaces allowed                               | `app.guests.phone`, and its normal form in `phone_normalised`           |
| Email address                       | Optional                                                                                  | `app.guests.email`, `email_normalised`                                  |
| Check-in date, check-out date       | Needed. Calendar dates; check-out after check-in                                          | `app.enquiries.check_in`, `check_out` (check-out is the day of leaving) |
| Adults, children                    | At least one adult                                                                        | `app.enquiries.adults`, `children`                                      |
| Villas                              | 1 to 5                                                                                    | `app.enquiries.units_requested`                                         |
| Anything we should know             | Optional. Up to 2,000 characters                                                          | `app.enquiries.message`                                                 |
| The room page the visitor came from | Hidden field, set from `/enquire?room=timber-room`. Only the three room journeys are kept | `app.enquiries.preferred_room`                                          |
| The consent box                     | Needed                                                                                    | `app.enquiries.consent_at`: the time of saving                          |

Stored with it, without the guest typing anything:

- `app.enquiries.reference`: for example `SH-7K3Q9D`, shown on the confirmation page.
- `app.enquiries.ip_hash`: a salted hash of the sender's address. **The address itself is never
  stored**, here or anywhere (`src/lib/security/ip.ts`).
- `app.enquiries.user_agent`: the browser's description of itself, cut to 400 characters.
- `app.enquiries.source_channel_id`: the channel `direct_website`.
- `app.audit_log`: two entries in the name of "Website visitor", `guest.create` (for a guest not
  seen before) and `enquiry.create`.
- `app.notification_outbox`: the notice to the owner, and the acknowledgement to the guest when
  an email address was given (section 8).
- `app.rate_limit_hits`: one count for the address hash and one for the site (section 5).

A guest is recognised only when the phone number and the email address are **exactly** the ones
of an earlier enquiry; otherwise a new guest record is made. Nothing a visitor types can change
an existing guest (`docs/BOOKING_API.md`, section 10).

An enquiry never holds nights: no row is written to `app.stay_allocations`.

`/privacy` tells guests the same in plain words (`privacyNotice` in `src/content/policies.ts`).
If a field is added to the form, change that notice in the same piece of work.

## 3. The path of a form

1. The page is rendered from `src/content` and constants. It does **not** read the database, so
   it also renders when the database is down. It issues the form token (section 4), which needs
   `SESSION_SECRET` only.
2. The visitor sends the form. With JavaScript it goes to the Server Action through React
   (`useActionState`); without, the same form is an ordinary POST to the same address and the
   server renders the page again with what the action returned. One code path, two transports.
3. `sendEnquiry` reads the fields by name (`readEnquiryForm`) and checks them
   (`parseEnquiryForm`). Every answer that is badly formed is reported at once, together with a
   check-in date in the past, so nobody sends the form twice to learn what is wrong. Numbers
   become numbers here. A form with such mistakes goes back to the visitor from this step:
   nothing below runs for it.
4. `submitEnquiry` then, in this order:
   1. runs the two robot checks (section 4);
   2. counts the enquiry against the rate limits (section 5);
   3. opens one transaction (`withTransaction`) and calls `createEnquiryInTx` with the actor
      `{ kind: 'public', label: 'Website visitor' }`. The booking core applies the property's
      own settings there: check-in not in the past and inside the booking window, the shortest
      and longest stay, the largest group, no more villas than are in service;
   4. queues the two notices in the same transaction (`queueEnquiryNotifications`), inside a
      savepoint: if queueing fails, the enquiry is still saved and the fault is logged;
   5. commits. The enquiry, its guest, its audit entries and (unless queueing them failed) its
      notices are saved together or not at all.
5. The action schedules `dispatchPendingNotifications()` with `after()`, so the emails go out
   once the response has left, and redirects to `/enquire/sent?ref=SH-…`.

The booking core's messages come back keyed by its own field names (`guest.phone`,
`unitsRequested`); `mapBookingErrors` puts them under the form's fields.

## 4. Robot checks

Two quiet checks, no puzzle for the guest (`src/lib/enquiry/spam-guard.ts`):

- **Honeypot.** The form has a text field named `details_check` that no person sees (moved off
  screen by the style sheet, out of the tab order, hidden from screen readers). Anything in it
  means a program filled the form.
- **Minimum fill time.** The page carries a token saying when the form was first shown. A form
  that comes back in under **3 seconds** was almost certainly not typed by a person. It is handed
  back to be sent once more, never quietly dropped.

The token is `v1.<time>.<random>.<signature>`: a time and a random value, nothing about the
visitor. It is signed with HMAC-SHA-256 under a key derived from `SESSION_SECRET`, so it cannot
be forged or back-dated, and it is accepted for **4 hours**, so a copied one cannot be replayed
for long. It is not single-use: within those four hours the rate limits are what bound a replay.

| What arrives                                          | What happens                                                                                                                                                            |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Honeypot filled                                       | **Discarded.** Nothing is saved or counted. The sender is redirected to the confirmation page, with a reference that belongs to no enquiry, exactly as a guest would be |
| The form came back in under 3 s                       | Nothing is saved. The form comes back with every answer kept and asks to be sent once more. By then the token is old enough, so a person only presses Send again        |
| Token older than 4 hours                              | Treated as a guest who left the page open: nothing is saved, the form comes back with every answer and a new token, and asks to be sent once more                       |
| Token missing, altered, or signed with another secret | The same as an expired one. (A deployment that changes `SESSION_SECRET` does this to forms already open.)                                                               |

The new token given to someone who is asked to send again is dated three seconds back, so that
pressing Send at once is not mistaken for a robot.

Both checks run on a form that has passed validation. A form with mistakes gets its messages
back whoever sent it, and keeps the token it came with.

Only the honeypot is answered with a quiet "sent", because no person can fill a field they cannot
see. A form that merely arrives too fast is handed back instead: a guest is never shown the
confirmation page when nothing was saved.

## 5. Rate limits

Fixed windows on `app.rate_limit_hits`, through `src/lib/security/rate-limit.ts`. One rule per
bucket; the numbers are in `src/lib/enquiry/throttle.ts`.

| Bucket                 | Key                     | Limit                  | Meant for                                                |
| ---------------------- | ----------------------- | ---------------------- | -------------------------------------------------------- |
| `enquiry:address`      | The salted address hash | **6 per hour**         | One visitor, or one household behind a shared connection |
| `enquiry:all`          | The whole site          | **60 per hour**        | The backstop if a flood arrives from many addresses      |
| `enquiry-hint:address` | The salted address hash | **30 per 10 minutes**  | The availability hint (section 7)                        |
| `enquiry-hint:all`     | The whole site          | **600 per 10 minutes** | The same, for the whole site                             |

- Only an enquiry that is about to be saved is counted. A form with mistakes costs nothing,
  however often it is sent; neither does a form the property's settings refuse (its count is
  given back), nor one from a robot.
- A visitor stopped by the site-wide limit gets their own count back.
- Requests whose address cannot be read share one allowance (`UNKNOWN_ADDRESS_KEY`).
- Windows follow the clock: the hour starts at :00. The message to the guest says how many
  minutes are left.

Six an hour is meant to be humane: a family comparing dates sends two or three enquiries. To
change a number, change the rule in `throttle.ts` and the matching expectation in
`tests/db/enquiry`.

## 6. What the guest sees in each case

| Case                                                     | What they see                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The enquiry is saved                                     | `/enquire/sent?ref=SH-…`: "We have your enquiry", the reference, what happens next, the phone numbers. No personal details are on that page, and it is kept out of search results                                                                                                                     |
| One or more answers are wrong                            | The same page, every answer kept. A summary at the top takes the focus, says how many answers need attention and links to each; each message also sits under its field and is tied to it (`aria-describedby`, `aria-invalid`)                                                                         |
| The property's settings do not allow the stay            | The same, with the booking core's own sentence under the field, for example "The shortest stay is 2 nights. Choose a later check-out."                                                                                                                                                                |
| The page had been open for more than four hours          | "Please send your enquiry once more", every answer kept                                                                                                                                                                                                                                               |
| The address has sent six enquiries this hour             | "We cannot take another enquiry just now": the minutes until it can be sent again, the phone numbers as links, every answer kept                                                                                                                                                                      |
| The site-wide limit is reached                           | The same message without the words about their connection                                                                                                                                                                                                                                             |
| The database does not answer                             | "Your enquiry has not been saved": said plainly, every answer kept, the phone numbers, and a button that opens the guest's email program with a message to the homestay already written from their answers (`enquiryMailtoHref`), so nothing is lost                                                  |
| A production server was started without `SESSION_SECRET` | The page shows "The enquiry form is not available at the moment" with the phone numbers and the email address in place of the form, and one line is written to the server log                                                                                                                         |
| JavaScript is off                                        | Everything above, as full page loads, with the browser's own date pickers and number fields. Four conveniences need JavaScript: check-out following check-in, the nights line changing as the dates change, a message leaving its field as soon as the answer is corrected, and the availability hint |

The confirmation page shows a reference only when the value in the address has the shape of an
enquiry reference (`SH-` and six characters of the reference alphabet). Anything else is not
printed, and the page then offers the way back to the form.

Nothing on either page states a time by which the homestay replies: none has been confirmed.

Faults are written to the server log as one line starting with `Enquiry form:` or
`Availability hint:`, with the name of the error and never the guest's details.

## 7. The availability hint

Off by default. While it is off:

- the form says nothing about free or full dates;
- `GET /api/availability` answers `{ "enabled": false }` after reading the one setting, and
  reads nothing about bookings.

When the owner switches it on, a visitor who has chosen both dates sees a note under them:

> **From our calendar.** Our calendar shows 3 villas free for all of these nights at the
> moment. This is information, not a promise: it can change before we reply, and we confirm
> availability ourselves.

The number is how many villas nothing holds on **any** night of the stay
(`unitsFreeThroughout`), read from `app.stay_allocations` through `availabilityProvider()` in
`src/lib/channels/availability-provider.ts`. The endpoint returns that one number:

```
GET /api/availability?checkIn=2027-02-14&checkOut=2027-02-16

200  { "enabled": false }                    the owner has not switched it on
200  { "enabled": true, "freeVillas": 3 }
400  { "error": "invalid_dates" }            not a stay an enquiry could ask for
429  { "error": "too_many_requests" }        with a Retry-After header
503  { "error": "unavailable" }              the database did not answer
```

No names, no dates of other stays, no reasons. It answers only for stays an enquiry could ask
for (not in the past, inside the booking window, no longer than the longest stay). The form asks
once the dates have been still for half a second, shows nothing when the answer is anything but
a number, and stops asking for the rest of the visit when told the hint is off.

**To switch it on:** in the dashboard, under Settings, turn on public availability. That sets
`properties.public_availability`. The same from code is
`updatePropertySettings({ publicAvailability: true }, actor)` (`docs/BOOKING_API.md`, section 8).
Switch it on only when the calendar in the dashboard is kept complete: every stay taken by phone
and every blocked night has to be in it, or the hint will show villas as free that are not.

## 8. Email notices

Each saved enquiry queues, in its own transaction:

| Message                  | To                                                                            | When                                      |
| ------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------- |
| `enquiry_received_owner` | `properties.notify_email` (dashboard), else `OWNER_NOTIFY_EMAIL`, else nobody | Always                                    |
| `enquiry_ack_guest`      | The guest's email address                                                     | Only when the guest gave an email address |

They are sent after the response by `dispatchPendingNotifications()`.

**When SMTP is not configured** (`SMTP_HOST` or `MAIL_FROM` unset), which is how `npm run dev`
runs:

- the enquiry is saved exactly as otherwise, and the guest sees the confirmation page;
- nothing is sent; each message is recorded in `app.notification_outbox` as
  `skipped_not_configured`, so the dashboard shows that a notice was due;
- with no owner address set either, the owner's notice is recorded with no recipient.

The owner then finds new enquiries in the dashboard. Once email is configured, a skipped message
can be sent from the dashboard's notifications page (`requeueNotification`, then dispatch).

A notice never blocks an enquiry: queueing runs in a savepoint and a failure there is logged;
sending happens after the response and never throws; a message the mail server refuses is
retried and finally marked `failed` (`docs/PLATFORM_API.md`, section 5.5).

## 9. Limits the owner can change

The date pickers and the number fields offer the bounds in `FORM_LIMITS`
(`src/lib/enquiry/constants.ts`), which repeat the defaults of a new property: check-in from
today to 365 days ahead, 1 to 30 nights, up to 40 guests, 1 to 5 villas. The page does not read
the settings, because it must render without the database.

The settings themselves (`properties.min_nights`, `max_nights`, `booking_window_days`,
`max_guests_per_enquiry`, and the villas in service) are applied when the form is sent, and they
are the ones that count:

- If the owner **narrows** a limit (a two-night minimum, say), a guest who asks for less is told
  so under the field, with every answer kept. Nothing else needs changing.
- If the owner **widens** a limit beyond a default (a 60-night stay, a booking window of two
  years), also raise the matching number in `FORM_LIMITS`, or the date picker will not offer the
  extra range.

## 10. Tests

```
npx vitest run --project unit tests/unit/enquiry
npx vitest run --project db tests/db/enquiry
npx playwright test tests/e2e/enquiry.spec.ts
```

| Where                       | What is covered                                                                                                                                                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/enquiry`        | The schema (names, phone formats, dates, numbers, trimming, the message cap, the room), reading the posted form, the token (valid, too fast, expired, altered, forged), the email draft, and the form itself rendered in every state                     |
| `tests/db/enquiry`          | `submitEnquiry` against a real PostgreSQL: what is stored, the address hash, the audit entries, the two notices, the property's limits, the rate limits, the robot path, a stale token, the database down, a failure while queueing; the hint off and on |
| `tests/e2e/enquiry.spec.ts` | In a browser, on a desktop and a phone size: the page and its accessibility, validation and focus, the room note, the confirmation page, and a full enquiry with and without JavaScript                                                                  |

The database tests start their own PostgreSQL. On a machine where other test runs are active,
give this one its own port and folder first. In PowerShell:

```
$env:TEST_DB_PORT = '54353'; $env:TEST_DB_DIR = '.local/test-pgdata-enquiry'
npx vitest run --project db tests/db/enquiry
```

The browser tests send **two** real enquiries per run, both on the desktop project. The address
limit of six an hour applies to them too: three runs against the same server within one hour
reach it. `npm run test:e2e` starts a fresh database each time, so this only matters against a
server started by hand; there, either wait for the next hour or empty the counters:

```sql
delete from app.rate_limit_hits where bucket like 'enquiry%';
```

To let those tests check what was stored when the server was started by hand, name its database.
In PowerShell:

```
$env:E2E_BASE_URL = 'http://localhost:3000'
$env:E2E_DATABASE_URL = 'postgres://postgres:postgres@127.0.0.1:54341/siri_homestay'
npx playwright test tests/e2e/enquiry.spec.ts
```

## 11. Before going live

1. **`SESSION_SECRET`** must be set (at least 32 random characters). Without it the form is not
   offered at all. Changing it later makes forms that are open at that moment ask to be sent
   once more; nothing is lost.
2. **The client address.** The per-address limit trusts the first entry of `X-Forwarded-For`
   (`docs/PLATFORM_API.md`, section 10). If the hosting passes no address header, every visitor
   shares one allowance of six enquiries an hour: check this on the real host by sending one
   enquiry and looking at `app.enquiries.ip_hash`, which must not be empty.
3. **The owner's address** for notices: set it in the dashboard, or `OWNER_NOTIFY_EMAIL`.
4. **Email**: `SMTP_HOST`, `MAIL_FROM` and the rest (`.env.example`). Until then, section 8.
5. **The availability hint** stays off until the calendar is trustworthy (section 7).
6. A form sent twice in quick succession without JavaScript (a double tap) makes two enquiries
   with two references. With JavaScript the button is disabled while the form is on its way.
