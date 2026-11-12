# Architecture and build contract

This file is the single source of truth for everyone building the Siri Homestay website. If your
task brief and this file disagree, this file wins; report the conflict in your result.

Read first: `docs/source/CLIENT_BRIEF.md`, `docs/source/PROPERTY_FACTS.md`,
`docs/source/PHOTO_CATALOG.md`. Before writing Next.js code, read `docs/NEXT16_NOTES.md` and the
guide it points to under `node_modules/next/dist/docs/` (this is Next.js 16.4; several APIs differ
from older versions).

## 1. Non-negotiable rules

1. **Nothing invented.** Every public statement traces to `docs/source/PROPERTY_FACTS.md` with
   status A or B. No prices, no guest capacity, no room names beyond the working titles there, no
   distances, no reviews, no awards, no stock imagery, no AI-generated imagery. Only photographs
   listed in `docs/source/PHOTO_CATALOG.md`.
2. **No invented availability.** The public site never says dates are free or full unless the owner
   has switched on `properties.public_availability`; even then it reads real rows only. Default
   wording: the homestay confirms availability after the enquiry.
3. **No payments.** Nothing collects money or card details.
4. **No OTA connection.** Airbnb and MakeMyTrip exist only as rows marked "not connected" and as
   interfaces. No network calls to them, no simulated sync, no "connected" wording anywhere.
5. **Public pages never need the database.** They render from `src/content`. Only the enquiry
   submission, the optional public availability hint and the dashboard touch PostgreSQL. A database
   outage must not take the brochure site down.
6. **Motion is an enhancement.** All content is present and readable with JavaScript off, with
   reduced motion on, and on a small phone.

## 2. Stack

Next.js 16.4.3 (App Router, `src/`), React 19.3, TypeScript strict (`noUncheckedIndexedAccess`),
Tailwind CSS 4.3 (tokens in `src/app/globals.css` via `@theme`), PostgreSQL 15+ through
`postgres` 3.4 (postgres.js), Zod 4, jose (session tokens), nodemailer (optional email), sharp
(image pipeline), lucide-react (icons), Fraunces Variable and Manrope Variable from `@fontsource`
(self-hosted, no font CDN). Tests: Vitest 5 (`unit` and `db` projects), Playwright 1.63 with
`@axe-core/playwright`. Local database: `embedded-postgres` (real PostgreSQL 17 from npm; works
on Windows, macOS, Linux; no Docker).

**Dependencies are fixed.** Do not add, remove or upgrade packages and do not run `npm install`.
If you believe one is missing, say so in your result and work without it. There is no three.js,
no animation library, no UI kit: motion is written by hand (WebGL and CSS), which keeps the pages
light.

The developer who runs this is on **Windows**: every npm script must work in PowerShell. Scripts
are TypeScript run with `tsx`; no bash, no `rm -rf`, no `&&`-chained environment assignments
(`FOO=1 cmd` does not work in PowerShell; read options from `process.env` or CLI flags inside the
script instead).

## 3. Folders and who owns them

```
siri-homestay/
  assets-src/            original photographs, depth maps, brand files (inputs, never served)
  public/media/<id>/     generated web images (committed)            owner: assets
  db/migrations/         NNNN_name.sql                               owner: booking-core
  db/seed/               seed.ts (base data), seed-demo.ts (tests)   owner: booking-core
  docs/                  documentation
  scripts/               CLI (tsx). lib/, dev.ts, db-*.ts exist      owner: orchestrator
    media-build.ts                                                   owner: assets
    admin-create.ts, lib/dev-admin.ts                                owner: booking-core
  src/
    proxy.ts             CSP nonce, dashboard redirect               owner: orchestrator
    app/
      layout.tsx, globals.css, not-found.tsx, error.tsx,
      global-error.tsx, icon.svg, apple-icon.tsx, robots.ts,
      sitemap.ts, manifest.ts, (site)/layout.tsx                     owner: design-system
      (site)/            public pages: one folder per route          owner: public pages (see 9)
      admin/             dashboard                                   owner: admin
      api/health/route.ts                                            owner: booking-core
      lab/               style guide and motion lab, development
                         only (404 in production)                    owner: design-system, cinema
    components/
      ui/                buttons, fields, cards, dialog ...          owner: design-system
      site/              header, footer, nav, photo, json-ld ...     owner: design-system
      cinema/            motion engine                               owner: cinema
      home/, stay/, explore/   scenes of the cinematic pages         owner: cinema-pages
      content/           pieces of the reading pages                 owner: content-pages
      booking/           enquiry form pieces                         owner: enquiry
      admin/             dashboard components                        owner: admin
    content/             typed site content (no database)
      media.types.ts     exists (contract)
      media.meta.ts, media.generated.ts, media.ts                    owner: assets
      site.ts            identity, contact, navigation               owner: orchestrator
      facts.ts, rooms.ts, experiences.ts, location.ts, policies.ts,
      home.ts            (words for the homepage scenes and the walk-through stops),
      confirm.ts         (dashboard only: never rendered publicly)   owner: content
      scenes.ts          camera moves, hotspots and timing that bind
                         home.ts to photographs                      owner: cinema-pages
    lib/
      env.ts, db.ts      exist                                       owner: orchestrator
      audit.ts           recordAudit, Actor                          owner: booking-core
      dates.ts           calendar-date helpers                       owner: booking-core
      enquiry/           form schema, server action, throttling      owner: enquiry
      admin/             dashboard action helpers, list queries      owner: admin
      booking/           domain services                             owner: booking-core
      channels/          OTA boundaries                              owner: booking-core
      auth/              password, session, guards                   owner: booking-core
      notify/            outbox, email                               owner: booking-core
      security/          rate limit, ip hash                         owner: booking-core
      cinema/            scroll, tier detection, shader source       owner: cinema
      seo/               metadata helpers, JSON-LD builders          owner: design-system
  tests/unit, tests/db, tests/e2e
```

Touch only files you own. If you need a change in someone else's file, do not edit it: describe
the exact change in your result. Shared, orchestrator-owned files (`package.json`, configs,
`src/proxy.ts`, `src/lib/env.ts`, `src/lib/db.ts`, `scripts/lib/*`) are edited only by the
orchestrator.

## 4. Working alongside other agents

Several agents work in this folder at once.

- Never commit, stash, reset or switch branches. The orchestrator commits.
- Never run `next build` or `next dev` with the default output folder. Use the folder and port
  given in your brief, via `process.env.NEXT_DIST_DIR` and `-p`. Stop any server you start.
  (On this Linux build machine `NEXT_DIST_DIR=.next-x npx next build` is fine for your own checks.)
- Database tests use the port given in your brief through `TEST_DB_PORT`.
- `npx tsc --noEmit` checks the whole project and may show other agents' unfinished work. Fix only
  errors in your own files; mention the rest.
- Lint and format your own files: `npx eslint <paths>` and `npx prettier --write <paths>`.
- Do not leave `TODO`, placeholder text, `lorem ipsum`, commented-out code or `console.log`.
  If something cannot be finished, finish what can be, and state plainly what is missing.

## 5. Code conventions

- Server-only modules start with `import 'server-only';`. Client components start with
  `'use client';` and are kept small; pages and layouts are server components.
- No `any`, no non-null `!` on external data, no `dangerouslySetInnerHTML` (one reviewed exception:
  the JSON-LD component). Validate every external input with Zod at the boundary.
- SQL: tagged templates only (`sql\`... ${value}\``), tables always schema-qualified (`app.units`).
Never build SQL from strings. Multi-statement changes run inside `sql.begin`.
- Dates of stays are calendar dates, `'YYYY-MM-DD'` strings, in the property's time zone
  (Asia/Kolkata). `check_out` is exclusive: a stay of 1 to 3 March occupies the nights of 1 and 2
  March. Never put a stay date through `new Date(string)` and local-time getters; use
  `src/lib/dates.ts`.
- Money: integer minor units (paise) plus ISO currency code. No floats.
- Errors shown to people say what happened and what to do next, in plain words.
- Copy: Indian English, warm and exact. No superlatives the facts do not carry, no exclamation
  marks, no "nestled", "hidden gem", "unforgettable". Sentence case for headings.
- Comments explain why, not what. No comment mentions an AI or a model.
- Accessibility target: WCAG 2.2 AA. Every interactive thing reachable and operable by keyboard,
  visible focus, labels on inputs, errors tied to fields with `aria-describedby`, colour contrast
  4.5:1 for text, touch targets at least 44 px, `lang="en-IN"`.

## 6. Database (schema `app`, PostgreSQL 15+)

All tables live in schema `app` (not `public`), so a hosted Postgres that auto-exposes `public`
over HTTP exposes nothing. The first migration runs `create extension if not exists btree_gist`
(verified available in the local PostgreSQL) and `create schema app`.

Common columns: `id uuid primary key default gen_random_uuid()`, `created_at timestamptz not null
default now()`, and `updated_at` maintained by a trigger where rows are edited. Use PostgreSQL
enum types for the status columns below. Add foreign keys, `not null`, check constraints and
indexes deliberately; the constraints listed are the minimum.

| Table                 | Purpose and key columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `properties`          | One row. `slug`, `name`, `timezone` ('Asia/Kolkata'), `currency` ('INR'), `check_in_time`, `check_out_time` (nullable: not yet confirmed), `min_nights` (1), `max_nights` (30), `booking_window_days` (365), `max_guests_per_enquiry` (40), `public_availability boolean default false`, `notify_email`, `contact_phone`                                                                                                                                                                                                                                                                                                              |
| `room_types`          | Sellable type. `property_id`, `code` (unique per property), `name`, `summary`, `base_occupancy`, `max_occupancy` (both nullable until confirmed), `is_published`, `sort_order`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `units`               | Physical inventory. `property_id`, `room_type_id`, `code` (unique per property), `name`, `status` (`active`, `out_of_service`), `sort_order`, `notes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `guests`              | `full_name`, `email`, `phone` (at least one of the two), `phone_normalised`, `email_normalised` (for de-duplication), `country`, `notes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `channels`            | Where a booking comes from. `code` unique: `direct_website`, `phone`, `whatsapp`, `walk_in`, `airbnb`, `makemytrip`, `other`. `name`, `kind` (`direct`, `offline`, `ota`), `connection_status` (`not_applicable`, `not_connected`, `connected`, `error`), `is_active`                                                                                                                                                                                                                                                                                                                                                                 |
| `enquiries`           | A request from the website. `reference` (unique, human-readable, e.g. `SH-7K3Q9D`), `property_id`, `guest_id`, `room_type_id` (nullable), `preferred_room` (text, the room-journey slug the guest came from), `check_in`, `check_out` (check `check_out > check_in`), `adults >= 1`, `children >= 0`, `units_requested` (1 to 20), `message`, `status` (`new`, `contacted`, `converted`, `declined`, `spam`, `closed`), `source_channel_id`, `consent_at not null`, `ip_hash`, `user_agent`, `handled_by`, `handled_at`, `internal_notes`                                                                                             |
| `reservations`        | A stay the owner has entered or accepted. `reference` (unique, e.g. `SR-4M8T2X`), `property_id`, `guest_id`, `enquiry_id` (nullable), `status` (`tentative`, `confirmed`, `checked_in`, `checked_out`, `cancelled`, `no_show`), `check_in`, `check_out`, `adults`, `children`, **`source_channel_id not null`**, **`external_reference`**, **`external_payload jsonb`** (unique on channel + external reference when present), `quoted_total_minor`, `currency`, `payment_status` (`not_requested`, `pending`, `paid`, `refunded`; a record only, nothing is collected), `notes`, `cancelled_at`, `cancellation_reason`, `created_by` |
| `stay_allocations`    | **The one source of truth for which unit is taken on which nights.** `unit_id`, `kind` (`reservation`, `block`, `external_hold`), `reservation_id` (cascade), `starts_on`, `ends_on` (exclusive; check `ends_on > starts_on`), `reason` (for blocks), `external_reference`, `is_active boolean default true`, `created_by`. Check: `reservation_id` is set exactly when `kind = 'reservation'`. **Constraint `stay_allocations_no_overlap`: `exclude using gist (unit_id with =, daterange(starts_on, ends_on, '[)') with &&) where (is_active)`**                                                                                    |
| `rate_plans`          | `property_id`, `room_type_id` (nullable), `name`, `basis` (`per_person_per_night`, `per_unit_per_night`), `amount_minor`, `currency`, `includes`, `conditions`, `source_note`, `is_published boolean default false`, `valid_from`, `valid_to`                                                                                                                                                                                                                                                                                                                                                                                         |
| `channel_listings`    | Phase 2 reference fields. `channel_id`, `property_id`, `room_type_id`, `unit_id` (nullable), `external_listing_id`, `external_listing_url`, `external_room_id`, `calendar_import_url`, `calendar_export_token` (unique), `mapping_status` (`unmapped`, `mapped`, `paused`), `notes`, `last_synced_at`                                                                                                                                                                                                                                                                                                                                 |
| `sync_runs`           | `channel_id`, `listing_id`, `direction` (`inbound`, `outbound`), `scope` (`availability`, `reservations`, `rates`, `content`), `status` (`queued`, `running`, `succeeded`, `failed`, `skipped`), `trigger` (`manual`, `schedule`, `webhook`), `started_at`, `finished_at`, `items_seen`, `items_changed`, `error_message`, `details jsonb`                                                                                                                                                                                                                                                                                            |
| `sync_events`         | Per-record audit of a sync run. `sync_run_id`, `entity_type`, `entity_id`, `external_id`, `action` (`created`, `updated`, `cancelled`, `skipped`, `conflict`, `error`), `message`, `payload jsonb`                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `admin_users`         | `email` (unique, stored lower-case), `display_name`, `password_hash`, `role` (`owner`, `manager`), `is_active`, `session_version int default 1`, `failed_login_count`, `locked_until`, `last_login_at`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `rate_limit_hits`     | `bucket`, `key_hash`, `window_start`, `count`; primary key on the three; used for login and enquiry throttling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `audit_log`           | Append-only. `id bigint identity`, `at`, `actor_admin_id`, `actor_label`, `action` (e.g. `reservation.create`), `entity_type`, `entity_id`, `summary`, `before jsonb`, `after jsonb`, `ip_hash`                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `notification_outbox` | `kind` (`enquiry_received_owner`, `enquiry_ack_guest`, `reservation_confirmed_guest`, `reservation_cancelled_guest`), `recipient`, `subject`, `body_text`, `related_type`, `related_id`, `status` (`pending`, `sent`, `failed`, `skipped_not_configured`), `attempts`, `last_error`, `sent_at`                                                                                                                                                                                                                                                                                                                                        |

### Booking rules (enforced in the database where possible, and in `src/lib/booking`)

- A reservation holds its nights through one `stay_allocations` row per unit. Statuses
  `tentative`, `confirmed`, `checked_in`, `checked_out` hold nights (`is_active = true`);
  `cancelled` and `no_show` release them (`is_active = false`, row kept for history).
- A manual block is a `stay_allocations` row with `kind = 'block'`.
- Overlap is impossible: the exclusion constraint rejects it with SQLSTATE `23P01`. The service
  catches that code and throws `UnitUnavailableError` naming the unit and dates. Two people saving
  at the same instant cannot both succeed; there is a test that proves it with concurrent inserts.
- Back-to-back stays are allowed (one guest leaves on the day the next arrives).
- A unit that is `out_of_service` cannot receive new allocations.
- Status moves: `tentative → confirmed → checked_in → checked_out`; `tentative|confirmed →
cancelled`; `confirmed → no_show`. Nothing leaves `checked_out`, `cancelled` or `no_show`
  except an owner "reopen" of a cancelled reservation, which must win its nights again.
- Changing a reservation's dates or units replaces its allocations inside one transaction.
- Every create, change, status move, block, unblock, login and failed login writes `audit_log`.
- An enquiry never holds nights. Converting an enquiry creates a reservation (tentative or
  confirmed) on chosen units and marks the enquiry `converted`.

### Seed (`db/seed/seed.ts`, idempotent, `export async function seedBaseData(sql)`)

- Property `siri-homestay`, "Siri Homestay", check-in and check-out times null.
- One room type `villa` ("Villa"), occupancy null, published.
- Five units `villa-1` to `villa-5`, named "Villa 1" to "Villa 5", active.
- Channels: the seven codes above. `airbnb` and `makemytrip` are `kind = 'ota'`,
  `connection_status = 'not_connected'`; the rest `not_applicable`.
- Two **unpublished** rate plans from the existing site's 2022 page (see PROPERTY_FACTS, status C)
  with `source_note` saying so.
- No guests, enquiries, reservations or blocks. The calendar starts empty because nothing about
  real bookings was supplied.

`db/seed/seed-demo.ts` (`seedDemoData(sql)`) adds clearly fictional guests, enquiries,
reservations and blocks **for automated tests only**. It is never run by `npm run dev`.

`scripts/lib/dev-admin.ts` exports `ensureDevAdmin(sql): Promise<{ email: string; password:
string; created: boolean }>`: creates `owner@sirihomestay.local` with a random password on first
run and writes both to `.local/dev-admin.txt`; later runs return `created: false` and the stored
password. `scripts/admin-create.ts` creates or resets a real dashboard user
(`npm run admin:create -- --email you@example.com --name "Your Name"`; it prints a generated
password once, or accepts `--password`).

## 7. OTA boundaries (`src/lib/channels`)

- `types.ts`: provider-independent shapes: `ChannelCode`, `ExternalReservation`,
  `AvailabilityUpdate` (unit or room type, date range, available count), `ChannelCapabilities`,
  and the `ChannelAdapter` interface (`pullReservations`, `pushAvailability`, `pullBlockedDates`,
  each optional and each taking a listing reference).
- `availability-provider.ts`: `AvailabilityProvider` interface and `LocalInventoryProvider`, the
  only implementation, reading `stay_allocations`. Anything shown to the public (the optional
  availability hint on the enquiry form) asks through this interface: it is the seam Phase 2
  extends, and it carries counts and dates only, never guest names. The dashboard uses the booking
  core's own detailed reads (`getCalendar`, `getUnitAvailability`), which name the guest or the
  reason behind each held night. Both read the same single table.
- `calendar-sync.ts`: `CalendarSyncService` interface (import a remote calendar into
  `external_hold` allocations; export ours). `ical.ts`: a pure RFC 5545 serialiser and parser for
  date-only events, unit-tested. No route serves it and nothing fetches a URL in Phase 1.
- `reconcile.ts`: pure function deciding what an inbound external reservation means for the local
  record (create, update, cancel, conflict). Unit-tested.
- `sync-log.ts`: writes `sync_runs` and `sync_events`.
- `registry.ts`: adapters by channel code. Phase 1 registers **none** for `airbnb` and
  `makemytrip`; `getAdapter` returns `null` and callers show "Not connected".

## 8. Security

- Sessions: cookie `sh_session`, a signed token (jose, HS256, `SESSION_SECRET`) holding the admin
  id and `session_version`; `HttpOnly`, `SameSite=Lax`, `Secure` in production, 12-hour life.
  `requireAdmin()` re-reads the user on every dashboard request and server action (active?
  version matches?). Sign-out everywhere increments `session_version`.
- Passwords: `scrypt` from `node:crypto` with a per-user salt, constant-time comparison, minimum
  12 characters. Login is throttled per account and per IP hash; generic error text.
- IP addresses are never stored: only a salted SHA-256 hash (`ipHashSalt()`).
- Enquiry form: Zod validation, honeypot field, minimum fill time, rate limit per IP hash,
  length caps, consent required. Server actions are the only write path from the public site.
- CSP with a per-request nonce is set in `src/proxy.ts`; inline scripts need the nonce (read it
  from the `x-nonce` request header). No third-party scripts, fonts, analytics or embeds.
- The dashboard is `noindex`, never cached, and absent from the sitemap.

## 9. Pages

Public, under `src/app/(site)/` (shared header and footer in `(site)/layout.tsx`, owned by
design-system):

| Route                       | Owner         | Content                                                                                                                                         |
| --------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                         | cinema-pages  | Cinematic scroll homepage (storyboard below)                                                                                                    |
| `/explore`                  | cinema-pages  | The walk-through: move from scene to scene through real photographs                                                                             |
| `/stay`                     | cinema-pages  | The five villas, what every room has (visible facts only), the three room journeys                                                              |
| `/stay/[slug]`              | cinema-pages  | Room journey page: doorway arrival, bed as focal image, interior, bathroom, gallery, enquire. Slugs: `timber-room`, `garden-room`, `white-room` |
| `/gallery`                  | content-pages | Every photograph, filterable, with a keyboard-accessible lightbox                                                                               |
| `/estate`                   | content-pages | Land and facilities: 4.28 acres, five villas, dining hall, lawn, pond, kitchen, on-site staff, power backup, licence                            |
| `/experiences`              | content-pages | Food and things to do, with status-B items worded as "ask us"                                                                                   |
| `/location`                 | content-pages | Address, redrawn road sketch (SVG), maps link, nearby places                                                                                    |
| `/contact`                  | content-pages | Phones, email, WhatsApp link, address, enquiry call to action                                                                                   |
| `/enquire`, `/enquire/sent` | enquiry       | Enquiry form and confirmation with reference                                                                                                    |
| `/privacy`                  | content-pages | What the enquiry form collects and why                                                                                                          |

Dashboard, under `src/app/admin/` (owner: admin): `login`, `/admin` (today: new enquiries,
arrivals, departures, 14-day occupancy), `enquiries`, `enquiries/[id]`, `reservations`,
`reservations/new`, `reservations/[id]`, `calendar` (units by days, block and unblock),
`villas` (room types and units), `guests`, `rates`, `channels` (reference fields, status "Not
connected"), `notifications`, `confirm` (the list of facts awaiting the client's confirmation),
`audit`, `settings`, `account`.

## 10. Identity

The existing logo (a roof line over a leaf motif, "SIRI" in olive-gold capitals, "homestay" in
green script) is only 106 px wide. The new identity keeps its idea and redraws it as SVG: a single
roof line with the upturned eave, a simplified leaf sprig, "Siri" set in Fraunces, "Homestay" in
small spaced Manrope capitals. It is marked for the client's approval.

Colour comes from the property's own materials:

| Token            | Hex       | Taken from                  |
| ---------------- | --------- | --------------------------- |
| `forest-950`     | `#0d1712` | the ridge at night          |
| `forest-800`     | `#1c3528` | canopy                      |
| `forest-600`     | `#2f5a41` | bamboo leaf, the logo green |
| `bamboo-500`     | `#c5a332` | bamboo culm, the logo gold  |
| `bamboo-300`     | `#e2cb7c` | lamplight on bamboo         |
| `terracotta-600` | `#b0563a` | roof tile                   |
| `laterite-700`   | `#7a3f27` | red earth                   |
| `plaster-50`     | `#f7f3ea` | villa walls                 |
| `plaster-200`    | `#e6dcc8` | paving stone                |
| `dusk-900`       | `#191a2c` | sky after sunset            |
| `dusk-400`       | `#8d7fa6` | sky at dusk                 |

Two surfaces: **night** (forest-950 ground, plaster text) for cinematic sections and the
dashboard chrome, **day** (plaster-50 ground, forest-950 text) for reading pages. The design-system
owner may adjust shades to pass contrast, and documents the final tokens in
`docs/DESIGN_SYSTEM.md`.

Type: Fraunces Variable for display (low contrast, slightly soft, optical size on), Manrope
Variable for text and interface. Motion: slow and continuous, like walking; one easing curve
`cubic-bezier(0.22, 1, 0.36, 1)`; nothing bounces.

## 11. The motion system (`src/components/cinema`, `src/lib/cinema`)

Three tiers, chosen once on the client by `MotionProvider`:

- **full**: desktop-class device, WebGL available, no reduced-motion preference.
- **lite**: touch device or small viewport or low memory: smaller textures, shorter pinned
  sections, no pointer parallax; tilt (device orientation) only after a tap grants it.
- **still**: `prefers-reduced-motion`, the visitor's own "Reduce motion" switch, or no WebGL:
  photographs are static, scenes are ordinary sections, transitions are a short fade. The switch
  is remembered in the cookie `sh_motion` (value `reduce`, one year, no identifier) so the server
  can render the still layout at once; the privacy page names it.

Building blocks (owner: cinema):

- `Photo`: (design-system) `<picture>` from the manifest with AVIF, WebP, JPEG, sizes, blur
  preview and dominant colour; never shifts layout.
- `ScrollScene`: a tall section with a sticky stage; publishes progress 0 to 1 as the CSS variable
  `--p` and to subscribers, driven by one shared `requestAnimationFrame` loop; pauses off screen.
- `DepthStage`: a WebGL canvas drawing a photograph displaced by its depth map (camera offset,
  push-in, exposure, vignette, grain as uniforms), with dissolve between two photographs. Falls
  back to `Photo` with a CSS transform. Caps device pixel ratio, handles context loss, releases
  textures when off screen.
- `PhotoSequence`: several real photographs scrubbed by scroll with dissolves and slow camera
  moves (dusk to day, courtyard dusk to night).
- `DoorwayTransition`: mounted once in the root layout. `<DoorLink>` starts it: the doorway
  photograph grows from the clicked card, the camera pushes to the door opening (region `door` in
  the manifest), the room's bed photograph is revealed through the opening, the route changes
  underneath, and the overlay dissolves into the room page's hero, which is the same bed
  photograph in the same place. With reduced motion it is a plain navigation. It can never trap a
  visitor: any key, a second click, or two seconds without the next page ends it.
- `FilmGrain`, `Letterbox`, `SceneCaption`, `ScrollCue`, `MotionToggle`.

Homepage storyboard (owner: cinema-pages; real photographs only):

1. **Arrival.** Dark screen, the bars open on `ext-wide-dusk` with a slow push-in; name and place.
2. **Morning.** Scroll dissolves dusk into `ext-wide-day`; "Five villas on 4.28 acres".
3. **The grounds.** `ext-villas-day`, `ext-villa-gable`, `ext-door-path` with the estate facts.
4. **The path at night.** Walk forward along `ext-path-night` into `ext-courtyard-dusk` and
   `ext-courtyard-night`.
5. **Choose a door.** The three room journeys; each opens with the doorway transition.
6. **The lawn.** `lawn-day` and `lawn-night`; what happens there.
7. **At the table.** `dining`; food, worded per the facts file.
8. **Finding us.** The road sketch and nearby places.
9. **Enquire.**

The walk-through (`/explore`) is a small graph of scenes with labelled hotspots placed on things
visible in each photograph ("Walk to the villas", "Take the path", "Open the door"). It does not
draw a site plan: the real layout of the property was not supplied.

## 12. Environment, commands, ports

Environment variables are read only in `src/lib/env.ts` (see `.env.example`).

| Command                                                  | What it does                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`                                            | Local PostgreSQL, migrations, base data, dashboard login, `next dev` on 3000 |
| `npm run build`, `npm run start:local`                   | Production build, then run it locally with the same database                 |
| `npm run db:migrate`, `db:seed`, `db:reset`              | Database maintenance                                                         |
| `npm run admin:create`                                   | Create or reset a dashboard user                                             |
| `npm run media:build`                                    | Rebuild web images and the manifest from `assets-src`                        |
| `npm run lint`, `typecheck`, `test`, `test:e2e`, `check` | Quality gates                                                                |
| `npm run db:start`, `npm run db:prepare -- --name x`     | Local PostgreSQL on its own; an extra named database with base data          |
| `npm run e2e:server`                                     | What `test:e2e` starts: throw-away database, production build, `next start`  |

Ports: local database 54341; database tests 54342 (override with `TEST_DB_PORT`); end-to-end
database 54343 and app 3210. Agents get their own ports in their briefs.

A script that imports anything under `src/lib` marked `server-only` (the booking core, `db.ts`,
`audit.ts`) must be started as `tsx --conditions=react-server <script>`; plain `tsx` stops at the
marker. `db:prepare` and `e2e:server` do this.

In development open the site at `http://localhost:<port>`. `127.0.0.1` is allowed too; any other
address (a phone on the same network) must be listed in `DEV_ORIGINS`.
