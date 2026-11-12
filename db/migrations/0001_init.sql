-- Siri Homestay: initial schema (Phase 1).
--
-- Conventions used throughout (docs/DATABASE.md is the full reference):
--   * Every table lives in schema "app", never "public".
--   * Stay dates are calendar dates in the property's time zone. The last day of
--     a range (check_out, ends_on) is exclusive: 1 to 3 March holds the nights of
--     1 and 2 March.
--   * Money is an integer in minor units (paise) next to an ISO currency code.
--   * Timestamps are timestamptz(3): millisecond precision, so a value read into
--     a JavaScript Date and sent back compares equal to the stored one.
--   * Guards that application code must not be able to get round raise these
--     SQLSTATEs: SH001 (unit out of service), SH002 (allocation outside its
--     reservation), SH003 (audit log is append-only). Overlapping stays are
--     refused by the exclusion constraint stay_allocations_no_overlap (23P01).
--
-- The migration runner applies this file once, inside one transaction.

create extension if not exists btree_gist;

create schema app;

comment on schema app is
  'Siri Homestay application data. Kept out of "public" so that a hosted PostgreSQL which exposes "public" over HTTP exposes nothing.';

-- ---------------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------------

create type app.unit_status as enum ('active', 'out_of_service');
create type app.channel_kind as enum ('direct', 'offline', 'ota');
create type app.channel_connection_status as enum (
  'not_applicable', 'not_connected', 'connected', 'error'
);
create type app.enquiry_status as enum (
  'new', 'contacted', 'converted', 'declined', 'spam', 'closed'
);
create type app.reservation_status as enum (
  'tentative', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show'
);
create type app.payment_status as enum ('not_requested', 'pending', 'paid', 'refunded');
create type app.allocation_kind as enum ('reservation', 'block', 'external_hold');
create type app.rate_basis as enum ('per_person_per_night', 'per_unit_per_night');
create type app.listing_mapping_status as enum ('unmapped', 'mapped', 'paused');
create type app.sync_direction as enum ('inbound', 'outbound');
create type app.sync_scope as enum ('availability', 'reservations', 'rates', 'content');
create type app.sync_run_status as enum ('queued', 'running', 'succeeded', 'failed', 'skipped');
create type app.sync_trigger as enum ('manual', 'schedule', 'webhook');
create type app.sync_event_action as enum (
  'created', 'updated', 'cancelled', 'skipped', 'conflict', 'error'
);
create type app.admin_role as enum ('owner', 'manager');
create type app.notification_kind as enum (
  'enquiry_received_owner',
  'enquiry_ack_guest',
  'reservation_confirmed_guest',
  'reservation_cancelled_guest'
);
create type app.notification_status as enum (
  'pending', 'sent', 'failed', 'skipped_not_configured'
);

comment on type app.unit_status is
  'active: can be allocated. out_of_service: keeps the nights it already holds but takes no new ones (SH001).';
comment on type app.channel_kind is
  'direct: the homestay''s own website. offline: taken by the owner by phone, WhatsApp or in person. ota: an online travel agency.';
comment on type app.channel_connection_status is
  'not_applicable for channels that have nothing to connect. OTA channels are not_connected until a Phase 2 integration exists.';
comment on type app.reservation_status is
  'tentative, confirmed, checked_in and checked_out hold nights; cancelled and no_show release them.';
comment on type app.payment_status is
  'A record kept by the owner. Nothing in this system collects money.';
comment on type app.allocation_kind is
  'reservation: nights held by a reservation. block: nights closed by the owner. external_hold: nights taken on another calendar (Phase 2 import).';

-- ---------------------------------------------------------------------------
-- Shared trigger function
-- ---------------------------------------------------------------------------

create function app.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function app.set_updated_at() is
  'BEFORE UPDATE row trigger: stamps updated_at, whatever the statement supplied.';

-- ---------------------------------------------------------------------------
-- Property, room types, units
-- ---------------------------------------------------------------------------

create table app.properties (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  name text not null,
  timezone text not null default 'Asia/Kolkata',
  currency text not null default 'INR',
  check_in_time time,
  check_out_time time,
  min_nights integer not null default 1,
  max_nights integer not null default 30,
  booking_window_days integer not null default 365,
  max_guests_per_enquiry integer not null default 40,
  public_availability boolean not null default false,
  notify_email text,
  contact_phone text,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint properties_slug_key unique (slug),
  constraint properties_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint properties_name_not_blank check (btrim(name) <> ''),
  constraint properties_timezone_not_blank check (btrim(timezone) <> ''),
  constraint properties_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint properties_min_nights_check check (min_nights >= 1),
  constraint properties_max_nights_check check (max_nights >= min_nights),
  constraint properties_booking_window_check check (booking_window_days >= 1),
  constraint properties_max_guests_check check (max_guests_per_enquiry >= 1),
  constraint properties_notify_email_format check (
    notify_email is null or notify_email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
  ),
  constraint properties_contact_phone_not_blank check (
    contact_phone is null or btrim(contact_phone) <> ''
  )
);

comment on table app.properties is
  'The homestay and its booking settings. One row in Phase 1; every other table hangs off it so a second property would not need a redesign.';
comment on column app.properties.timezone is
  'IANA zone name. "Today" and every stay date are read in this zone.';
comment on column app.properties.check_in_time is
  'Null until the owner confirms it. Nothing may state a time while it is null.';
comment on column app.properties.check_out_time is
  'Null until the owner confirms it. Nothing may state a time while it is null.';
comment on column app.properties.min_nights is 'Shortest stay an enquiry may ask for.';
comment on column app.properties.max_nights is 'Longest stay an enquiry may ask for.';
comment on column app.properties.booking_window_days is
  'How many days ahead of today an enquiry may ask for.';
comment on column app.properties.max_guests_per_enquiry is
  'Upper limit on adults plus children in one website enquiry.';
comment on column app.properties.public_availability is
  'False: the public site says availability is confirmed after the enquiry. True: it may show a hint read from stay_allocations.';
comment on column app.properties.notify_email is
  'Where new-enquiry notifications go when the owner has set an address in the dashboard.';

create table app.room_types (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  code text not null,
  name text not null,
  summary text,
  base_occupancy integer,
  max_occupancy integer,
  is_published boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint room_types_property_id_fkey foreign key (property_id)
    references app.properties (id) on delete restrict,
  constraint room_types_property_code_key unique (property_id, code),
  constraint room_types_id_property_key unique (id, property_id),
  constraint room_types_code_format check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint room_types_name_not_blank check (btrim(name) <> ''),
  constraint room_types_base_occupancy_check check (base_occupancy is null or base_occupancy >= 1),
  constraint room_types_max_occupancy_check check (max_occupancy is null or max_occupancy >= 1),
  constraint room_types_occupancy_order check (
    base_occupancy is null or max_occupancy is null or max_occupancy >= base_occupancy
  )
);

comment on table app.room_types is
  'What is sold: a kind of accommodation. Units are the physical rooms of a type.';
comment on column app.room_types.code is
  'Stable lower-case identifier, unique within the property (for example "villa").';
comment on column app.room_types.base_occupancy is
  'Guests included in the base rate. Null until the owner confirms it.';
comment on column app.room_types.max_occupancy is
  'Most guests one unit sleeps. Null until the owner confirms it.';
comment on column app.room_types.is_published is
  'Whether the type may be offered to guests (for example as a choice on the enquiry form).';
comment on constraint room_types_id_property_key on app.room_types is
  'Target for composite foreign keys that keep a row and its room type in the same property.';

create table app.units (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  room_type_id uuid not null,
  code text not null,
  name text not null,
  status app.unit_status not null default 'active',
  sort_order integer not null default 0,
  notes text,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint units_property_id_fkey foreign key (property_id)
    references app.properties (id) on delete restrict,
  constraint units_room_type_fkey foreign key (room_type_id, property_id)
    references app.room_types (id, property_id) on delete restrict,
  constraint units_property_code_key unique (property_id, code),
  constraint units_id_property_key unique (id, property_id),
  constraint units_code_format check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint units_name_not_blank check (btrim(name) <> '')
);

comment on table app.units is
  'Physical inventory: one row per villa that can be given to a guest. The calendar is drawn from these rows.';
comment on column app.units.code is
  'Stable lower-case identifier, unique within the property (for example "villa-3").';
comment on column app.units.status is
  'out_of_service keeps existing allocations but refuses new ones (trigger stay_allocations_2_unit_in_service, SQLSTATE SH001).';
comment on column app.units.notes is 'Owner''s private notes about the unit.';
comment on constraint units_room_type_fkey on app.units is
  'A unit and its room type always belong to the same property.';

create index units_room_type_id_idx on app.units (room_type_id);

-- ---------------------------------------------------------------------------
-- Guests, channels, dashboard users
-- ---------------------------------------------------------------------------

create table app.guests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text,
  phone text,
  email_normalised text,
  phone_normalised text,
  country text,
  notes text,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint guests_full_name_not_blank check (btrim(full_name) <> ''),
  constraint guests_contact_required check (email is not null or phone is not null),
  constraint guests_email_format check (
    email is null or email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
  ),
  constraint guests_phone_not_blank check (phone is null or btrim(phone) <> ''),
  constraint guests_email_normalised_paired check ((email is null) = (email_normalised is null)),
  constraint guests_email_normalised_lowercase check (
    email_normalised is null
    or (
      email_normalised = lower(email_normalised)
      and email_normalised ~ '^[^@[:space:]]+@[^@[:space:]]+$'
    )
  ),
  constraint guests_phone_normalised_needs_phone check (
    phone_normalised is null or phone is not null
  ),
  constraint guests_phone_normalised_format check (
    phone_normalised is null or phone_normalised ~ '^\+?[0-9]+$'
  )
);

comment on table app.guests is
  'People who enquired or stayed. One person may have many enquiries and reservations.';
comment on column app.guests.email is 'The address as the guest gave it. Null when only a phone number is known.';
comment on column app.guests.phone is 'The number as the guest gave it. Null when only an email address is known.';
comment on column app.guests.email_normalised is
  'Lower-case form of email used to recognise a returning guest. Always set when email is set.';
comment on column app.guests.phone_normalised is
  'Digits of phone with an optional leading "+", used to recognise a returning guest. May be null when the number given could not be normalised.';
comment on column app.guests.notes is 'Owner''s private notes about the guest.';
comment on constraint guests_contact_required on app.guests is
  'A guest the homestay cannot reach is not a guest record: at least one of email and phone is required.';

create index guests_email_normalised_idx on app.guests (email_normalised)
  where email_normalised is not null;
create index guests_phone_normalised_idx on app.guests (phone_normalised)
  where phone_normalised is not null;

create table app.channels (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  kind app.channel_kind not null,
  connection_status app.channel_connection_status not null default 'not_applicable',
  is_active boolean not null default true,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint channels_code_key unique (code),
  constraint channels_code_format check (code ~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*$'),
  constraint channels_name_not_blank check (btrim(name) <> ''),
  constraint channels_connection_matches_kind check (
    (kind = 'ota') = (connection_status <> 'not_applicable')
  )
);

comment on table app.channels is
  'Where a booking comes from. Every enquiry and reservation names one. Airbnb and MakeMyTrip are rows here and nothing more in Phase 1.';
comment on column app.channels.code is
  'Stable identifier used by code: direct_website, phone, whatsapp, walk_in, airbnb, makemytrip, other.';
comment on column app.channels.connection_status is
  'For OTA channels only: not_connected until a real integration exists. Never set to connected by Phase 1 code.';
comment on column app.channels.is_active is
  'Whether the owner can pick the channel as the source of a new reservation. It says nothing about a connection.';
comment on constraint channels_connection_matches_kind on app.channels is
  'Only an OTA channel has a connection state; every other channel is not_applicable.';

create table app.admin_users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  display_name text not null,
  password_hash text not null,
  role app.admin_role not null default 'manager',
  is_active boolean not null default true,
  session_version integer not null default 1,
  failed_login_count integer not null default 0,
  locked_until timestamptz(3),
  last_login_at timestamptz(3),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint admin_users_email_key unique (email),
  constraint admin_users_email_lowercase check (email = lower(email)),
  constraint admin_users_email_format check (email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  constraint admin_users_display_name_not_blank check (btrim(display_name) <> ''),
  constraint admin_users_password_hash_not_blank check (btrim(password_hash) <> ''),
  constraint admin_users_session_version_check check (session_version >= 1),
  constraint admin_users_failed_login_count_check check (failed_login_count >= 0)
);

comment on table app.admin_users is
  'People who can sign in to the dashboard. Rows are deactivated, not deleted: the audit log refers to them.';
comment on column app.admin_users.email is 'Sign-in name. Stored lower-case; look it up with lower(input).';
comment on column app.admin_users.password_hash is 'scrypt hash with its salt. Never a password.';
comment on column app.admin_users.session_version is
  'Copied into each session token. Raising it signs the user out everywhere.';
comment on column app.admin_users.failed_login_count is
  'Consecutive failed sign-ins; reset to 0 by a successful one.';
comment on column app.admin_users.locked_until is
  'Sign-in is refused until this moment after too many failures. Null when not locked.';

-- ---------------------------------------------------------------------------
-- Enquiries and reservations
-- ---------------------------------------------------------------------------

create table app.enquiries (
  id uuid primary key default gen_random_uuid(),
  reference text not null,
  property_id uuid not null,
  guest_id uuid not null,
  room_type_id uuid,
  preferred_room text,
  check_in date not null,
  check_out date not null,
  adults integer not null,
  children integer not null default 0,
  units_requested integer not null default 1,
  message text,
  status app.enquiry_status not null default 'new',
  source_channel_id uuid not null,
  consent_at timestamptz(3) not null,
  ip_hash text,
  user_agent text,
  handled_by uuid,
  handled_at timestamptz(3),
  internal_notes text,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint enquiries_reference_key unique (reference),
  constraint enquiries_reference_format check (reference ~ '^SH-[0-9A-Z]{4,12}$'),
  constraint enquiries_property_id_fkey foreign key (property_id)
    references app.properties (id) on delete restrict,
  constraint enquiries_guest_id_fkey foreign key (guest_id)
    references app.guests (id) on delete restrict,
  constraint enquiries_room_type_fkey foreign key (room_type_id, property_id)
    references app.room_types (id, property_id) on delete restrict,
  constraint enquiries_source_channel_id_fkey foreign key (source_channel_id)
    references app.channels (id) on delete restrict,
  constraint enquiries_handled_by_fkey foreign key (handled_by)
    references app.admin_users (id) on delete restrict,
  constraint enquiries_dates_check check (check_out > check_in),
  constraint enquiries_adults_check check (adults >= 1),
  constraint enquiries_children_check check (children >= 0),
  constraint enquiries_units_requested_check check (units_requested between 1 and 20),
  constraint enquiries_ip_hash_format check (
    ip_hash is null or ip_hash ~ '^[A-Za-z0-9+/=_-]{32,128}$'
  )
);

comment on table app.enquiries is
  'A request sent from the website. An enquiry never holds nights; the owner answers it and may convert it into a reservation.';
comment on column app.enquiries.reference is
  'What the guest quotes on the phone: "SH-" followed by 4 to 12 capital letters and digits (for example SH-7K3Q9D).';
comment on column app.enquiries.room_type_id is 'The room type asked for, when the form offered a choice.';
comment on column app.enquiries.preferred_room is
  'The room-journey page the guest came from (for example "timber-room"). A hint for the owner, not a promise of a particular villa.';
comment on column app.enquiries.check_out is 'Departure day, exclusive: the guest does not sleep that night.';
comment on column app.enquiries.units_requested is 'How many villas the guest asked for.';
comment on column app.enquiries.source_channel_id is 'direct_website for everything the public form sends.';
comment on column app.enquiries.consent_at is
  'When the guest agreed to be contacted about this enquiry. The form cannot be sent without it.';
comment on column app.enquiries.ip_hash is
  'Salted SHA-256 of the sender''s address, for rate limiting and abuse review. The address itself is never stored.';
comment on column app.enquiries.handled_by is 'Dashboard user who last changed the status.';
comment on column app.enquiries.internal_notes is 'Owner''s private notes. Never shown to the guest.';
comment on constraint enquiries_ip_hash_format on app.enquiries is
  'Accepts a hex or base64 digest only, so a raw IP address (dots or colons) cannot be stored by mistake.';

create index enquiries_status_created_at_idx on app.enquiries (status, created_at desc);
create index enquiries_created_at_idx on app.enquiries (created_at desc);
create index enquiries_check_in_idx on app.enquiries (check_in);
create index enquiries_guest_id_idx on app.enquiries (guest_id);

create table app.reservations (
  id uuid primary key default gen_random_uuid(),
  reference text not null,
  property_id uuid not null,
  guest_id uuid not null,
  enquiry_id uuid,
  status app.reservation_status not null default 'tentative',
  check_in date not null,
  check_out date not null,
  adults integer not null,
  children integer not null default 0,
  source_channel_id uuid not null,
  external_reference text,
  external_payload jsonb,
  quoted_total_minor integer,
  currency text not null default 'INR',
  payment_status app.payment_status not null default 'not_requested',
  notes text,
  cancelled_at timestamptz(3),
  cancellation_reason text,
  created_by uuid,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint reservations_reference_key unique (reference),
  constraint reservations_reference_format check (reference ~ '^SR-[0-9A-Z]{4,12}$'),
  constraint reservations_property_id_fkey foreign key (property_id)
    references app.properties (id) on delete restrict,
  constraint reservations_guest_id_fkey foreign key (guest_id)
    references app.guests (id) on delete restrict,
  constraint reservations_enquiry_id_fkey foreign key (enquiry_id)
    references app.enquiries (id) on delete restrict,
  constraint reservations_source_channel_id_fkey foreign key (source_channel_id)
    references app.channels (id) on delete restrict,
  constraint reservations_created_by_fkey foreign key (created_by)
    references app.admin_users (id) on delete restrict,
  constraint reservations_channel_external_reference_key
    unique (source_channel_id, external_reference),
  constraint reservations_external_reference_not_blank check (
    external_reference is null or btrim(external_reference) <> ''
  ),
  constraint reservations_dates_check check (check_out > check_in),
  constraint reservations_adults_check check (adults >= 1),
  constraint reservations_children_check check (children >= 0),
  constraint reservations_quoted_total_check check (
    quoted_total_minor is null or quoted_total_minor >= 0
  ),
  constraint reservations_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint reservations_cancelled_at_matches_status check (
    (status = 'cancelled') = (cancelled_at is not null)
  )
);

comment on table app.reservations is
  'A stay the owner has entered or accepted. Its nights are held by stay_allocations rows, one per unit.';
comment on column app.reservations.reference is
  'What the guest quotes: "SR-" followed by 4 to 12 capital letters and digits (for example SR-4M8T2X).';
comment on column app.reservations.enquiry_id is 'The website enquiry this stay grew out of, if any.';
comment on column app.reservations.status is
  'tentative, confirmed, checked_in and checked_out hold nights (allocations active); cancelled and no_show release them (allocations inactive).';
comment on column app.reservations.check_out is 'Departure day, exclusive: the guest does not sleep that night.';
comment on column app.reservations.source_channel_id is
  'Where the booking came from. Required, so a Phase 2 import and a phone booking are told apart from the first day.';
comment on column app.reservations.external_reference is
  'The booking''s identifier on the source channel (an OTA confirmation code). Unique within a channel; null for direct and offline bookings.';
comment on column app.reservations.external_payload is
  'The source channel''s own record of the booking, kept as received. Null for bookings entered by hand.';
comment on column app.reservations.quoted_total_minor is
  'Total the owner quoted, in minor units of currency (paise). Null when nothing was quoted.';
comment on column app.reservations.payment_status is
  'The owner''s record of whether the guest has paid. Nothing here collects money.';
comment on column app.reservations.cancelled_at is 'Set exactly while status is cancelled; cleared when a cancelled stay is reopened.';
comment on column app.reservations.created_by is
  'Dashboard user who entered it. Null when no dashboard user did (for example an import).';
comment on constraint reservations_channel_external_reference_key on app.reservations is
  'One local reservation per external booking: an import can upsert on (source_channel_id, external_reference). Rows without an external reference never collide.';

create index reservations_status_check_in_idx on app.reservations (status, check_in);
create index reservations_check_in_idx on app.reservations (check_in);
create index reservations_check_out_idx on app.reservations (check_out);
create index reservations_created_at_idx on app.reservations (created_at desc);
create index reservations_guest_id_idx on app.reservations (guest_id);
create index reservations_enquiry_id_idx on app.reservations (enquiry_id)
  where enquiry_id is not null;

-- ---------------------------------------------------------------------------
-- Stay allocations: which unit is taken on which nights
-- ---------------------------------------------------------------------------

create table app.stay_allocations (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null,
  kind app.allocation_kind not null,
  reservation_id uuid,
  starts_on date not null,
  ends_on date not null,
  reason text,
  external_reference text,
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint stay_allocations_unit_id_fkey foreign key (unit_id)
    references app.units (id) on delete restrict,
  constraint stay_allocations_reservation_id_fkey foreign key (reservation_id)
    references app.reservations (id) on delete cascade,
  constraint stay_allocations_created_by_fkey foreign key (created_by)
    references app.admin_users (id) on delete restrict,
  constraint stay_allocations_dates_check check (ends_on > starts_on),
  constraint stay_allocations_kind_matches_reservation check (
    (kind = 'reservation') = (reservation_id is not null)
  ),
  constraint stay_allocations_no_overlap exclude using gist (
    unit_id with =,
    daterange(starts_on, ends_on, '[)') with &&
  ) where (is_active)
);

comment on table app.stay_allocations is
  'The one source of truth for which unit is taken on which nights. Reservations, owner blocks and external holds all hold nights through rows here, and only through rows here.';
comment on column app.stay_allocations.kind is
  'reservation: belongs to reservation_id. block: closed by the owner (see reason). external_hold: taken on another calendar (see external_reference).';
comment on column app.stay_allocations.reservation_id is
  'Set exactly when kind is reservation. Deleting the reservation deletes its allocations.';
comment on column app.stay_allocations.starts_on is 'First night held.';
comment on column app.stay_allocations.ends_on is
  'Exclusive: the day the unit is free again. A stay ending on a day and another starting that day do not overlap.';
comment on column app.stay_allocations.reason is 'Why the owner blocked the nights (blocks only).';
comment on column app.stay_allocations.external_reference is
  'Identifier of the event on the other calendar (external holds only).';
comment on column app.stay_allocations.is_active is
  'True while the row holds its nights. False once released (reservation cancelled or no_show, block lifted): the row stays for history and no longer takes part in the overlap check.';
comment on column app.stay_allocations.created_by is
  'Dashboard user who made it. Null when no dashboard user did (for example an import).';
comment on constraint stay_allocations_no_overlap on app.stay_allocations is
  'Two active allocations of one unit can never share a night. A violation is SQLSTATE 23P01 (exclusion_violation) carrying this constraint name; it also decides races between two people saving at once.';
comment on constraint stay_allocations_kind_matches_reservation on app.stay_allocations is
  'A reservation allocation always names its reservation; a block or external hold never does.';

create index stay_allocations_unit_dates_idx
  on app.stay_allocations (unit_id, starts_on, ends_on);
create index stay_allocations_active_dates_idx
  on app.stay_allocations (starts_on, ends_on) where is_active;
create index stay_allocations_reservation_id_idx
  on app.stay_allocations (reservation_id) where reservation_id is not null;

-- Three BEFORE triggers guard every write to stay_allocations. PostgreSQL fires
-- triggers of the same kind in name order, and here the order matters, so the
-- names carry a number:
--   1  the row must lie within its reservation's dates   (locks the reservation row)
--   2  the unit must be in service                       (locks the unit row)
--   3  wait for other writers of active allocations      (advisory lock)
-- The advisory lock comes last on purpose: a writer that is still waiting for a
-- reservation or unit row holds nothing another allocation writer needs, so the
-- simple cases (two bookings for the same nights, a booking against a
-- reservation someone else is editing) queue up and never deadlock.

create function app.stay_allocations_guard_within_reservation() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  reservation_row record;
begin
  if new.reservation_id is null then
    return new;
  end if;

  -- FOR SHARE makes a concurrent change of the reservation's dates wait for
  -- this transaction (and this one wait for it).
  select r.reference, r.check_in, r.check_out
    into reservation_row
    from app.reservations r
   where r.id = new.reservation_id
     for share;

  if found
    and (new.starts_on < reservation_row.check_in or new.ends_on > reservation_row.check_out)
  then
    raise exception 'Allocation % to % falls outside reservation % (% to %).',
      new.starts_on, new.ends_on,
      reservation_row.reference, reservation_row.check_in, reservation_row.check_out
      using errcode = 'SH002',
            detail = 'An allocation of a reservation must lie within its check-in and check-out dates.',
            hint = 'Change the reservation''s dates first, then write its allocations.',
            schema = 'app',
            table = 'stay_allocations',
            column = 'starts_on';
  end if;

  return new;
end;
$$;

comment on function app.stay_allocations_guard_within_reservation() is
  'Raises SH002 when a reservation allocation would start before check_in or end after check_out.';

create trigger stay_allocations_1_within_reservation
  before insert or update of reservation_id, starts_on, ends_on
  on app.stay_allocations
  for each row execute function app.stay_allocations_guard_within_reservation();

create function app.stay_allocations_guard_unit_in_service() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  unit_row record;
begin
  if not new.is_active then
    return new;
  end if;

  -- Shortening an allocation, or editing one without moving it, takes no night
  -- the row did not already hold, so it is not a new allocation.
  if tg_op = 'UPDATE' then
    if old.is_active
      and new.unit_id = old.unit_id
      and new.starts_on >= old.starts_on
      and new.ends_on <= old.ends_on
    then
      return new;
    end if;
  end if;

  -- FOR SHARE makes a concurrent change of the unit's status wait for this
  -- transaction (and this one wait for it), so the two cannot pass each other.
  select u.code, u.name, u.status
    into unit_row
    from app.units u
   where u.id = new.unit_id
     for share;

  if found and unit_row.status = 'out_of_service' then
    raise exception 'Unit "%" (%) is out of service and cannot take new allocations.',
      unit_row.name, unit_row.code
      using errcode = 'SH001',
            detail = format('Refused nights: %s to %s (end exclusive).', new.starts_on, new.ends_on),
            hint = 'Put the unit back in service first, or choose another unit.',
            schema = 'app',
            table = 'stay_allocations',
            column = 'unit_id';
  end if;

  return new;
end;
$$;

comment on function app.stay_allocations_guard_unit_in_service() is
  'Raises SH001 when a write would make an out-of-service unit hold nights it does not already hold.';

create trigger stay_allocations_2_unit_in_service
  before insert or update of unit_id, starts_on, ends_on, is_active
  on app.stay_allocations
  for each row execute function app.stay_allocations_guard_unit_in_service();

create function app.stay_allocations_serialise_writes() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- One transaction at a time may add or move active allocations; the others
  -- queue here until it ends. Without the queue, two conflicting inserts made at
  -- the same instant can each find the other's uncommitted row and wait for each
  -- other, and PostgreSQL then ends one of them with 40P01 (deadlock_detected)
  -- instead of the 23P01 the application handles. Queued, the later one always
  -- meets a committed row and gets 23P01 from stay_allocations_no_overlap.
  perform pg_advisory_xact_lock(hashtextextended('app.stay_allocations', 0));
  return new;
end;
$$;

comment on function app.stay_allocations_serialise_writes() is
  'Takes a transaction-level advisory lock so that writers of active allocations run one after another and the loser of a race always gets 23P01.';

create trigger stay_allocations_3_serialise_writes
  before insert or update of unit_id, starts_on, ends_on, is_active
  on app.stay_allocations
  for each row
  when (new.is_active)
  execute function app.stay_allocations_serialise_writes();

create function app.reservations_guard_allocations_within_dates() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  offending record;
begin
  -- Runs at commit, so it reads the reservation and its allocations as the
  -- transaction leaves them, not as they were when the dates changed.
  select r.reference, r.check_in, r.check_out, a.starts_on, a.ends_on, u.code as unit_code
    into offending
    from app.reservations r
    join app.stay_allocations a on a.reservation_id = r.id
    join app.units u on u.id = a.unit_id
   where r.id = new.id
     and (a.starts_on < r.check_in or a.ends_on > r.check_out)
   order by a.starts_on, u.code
   limit 1;

  if found then
    raise exception 'Reservation % now runs % to %, but its allocation of unit % still holds % to %.',
      offending.reference, offending.check_in, offending.check_out,
      offending.unit_code, offending.starts_on, offending.ends_on
      using errcode = 'SH002',
            detail = 'An allocation of a reservation must lie within its check-in and check-out dates.',
            hint = 'Replace the reservation''s allocations in the same transaction as the date change.',
            schema = 'app',
            table = 'reservations',
            column = 'check_in';
  end if;

  return null;
end;
$$;

comment on function app.reservations_guard_allocations_within_dates() is
  'Raises SH002 at commit when a reservation''s dates were changed and one of its allocations was left outside them.';

create constraint trigger reservations_allocations_within_dates
  after update of check_in, check_out
  on app.reservations
  deferrable initially deferred
  for each row
  when (old.check_in is distinct from new.check_in or old.check_out is distinct from new.check_out)
  execute function app.reservations_guard_allocations_within_dates();

-- ---------------------------------------------------------------------------
-- Rate plans
-- ---------------------------------------------------------------------------

create table app.rate_plans (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  room_type_id uuid,
  name text not null,
  basis app.rate_basis not null,
  amount_minor integer not null,
  currency text not null default 'INR',
  includes text,
  conditions text,
  source_note text,
  is_published boolean not null default false,
  valid_from date,
  valid_to date,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint rate_plans_property_id_fkey foreign key (property_id)
    references app.properties (id) on delete restrict,
  constraint rate_plans_room_type_fkey foreign key (room_type_id, property_id)
    references app.room_types (id, property_id) on delete restrict,
  constraint rate_plans_name_not_blank check (btrim(name) <> ''),
  constraint rate_plans_amount_check check (amount_minor >= 0),
  constraint rate_plans_currency_format check (currency ~ '^[A-Z]{3}$'),
  constraint rate_plans_validity_check check (
    valid_from is null or valid_to is null or valid_to >= valid_from
  )
);

comment on table app.rate_plans is
  'Tariffs the owner keeps for reference and quoting. The public site shows no prices; is_published is false unless the owner decides otherwise.';
comment on column app.rate_plans.room_type_id is 'Null when the rate is not tied to one room type.';
comment on column app.rate_plans.amount_minor is 'Price in minor units of currency (paise): 600000 is Rs 6,000.';
comment on column app.rate_plans.includes is 'What the price covers, in the owner''s words.';
comment on column app.rate_plans.conditions is 'When the rate applies (days of the week, group size and so on).';
comment on column app.rate_plans.source_note is
  'Where the figure came from and how far it can be trusted. Seeded rows say they are 2022 figures awaiting confirmation.';
comment on column app.rate_plans.valid_from is 'First day the rate applies. Null: no start limit.';
comment on column app.rate_plans.valid_to is 'Last day the rate applies, inclusive. Null: no end limit.';

create index rate_plans_property_id_idx on app.rate_plans (property_id);
create index rate_plans_room_type_id_idx on app.rate_plans (room_type_id)
  where room_type_id is not null;

-- ---------------------------------------------------------------------------
-- Phase 2 boundaries: channel listings and sync records
-- ---------------------------------------------------------------------------

create table app.channel_listings (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null,
  property_id uuid not null,
  room_type_id uuid not null,
  unit_id uuid,
  external_listing_id text,
  external_listing_url text,
  external_room_id text,
  calendar_import_url text,
  calendar_export_token text,
  mapping_status app.listing_mapping_status not null default 'unmapped',
  notes text,
  last_synced_at timestamptz(3),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint channel_listings_channel_id_fkey foreign key (channel_id)
    references app.channels (id) on delete restrict,
  constraint channel_listings_property_id_fkey foreign key (property_id)
    references app.properties (id) on delete restrict,
  constraint channel_listings_room_type_fkey foreign key (room_type_id, property_id)
    references app.room_types (id, property_id) on delete restrict,
  constraint channel_listings_unit_fkey foreign key (unit_id, property_id)
    references app.units (id, property_id) on delete restrict,
  constraint channel_listings_calendar_export_token_key unique (calendar_export_token),
  constraint channel_listings_external_listing_id_not_blank check (
    external_listing_id is null or btrim(external_listing_id) <> ''
  ),
  constraint channel_listings_external_room_id_not_blank check (
    external_room_id is null or btrim(external_room_id) <> ''
  ),
  constraint channel_listings_external_listing_url_http check (
    external_listing_url is null or external_listing_url ~* '^https?://[^[:space:]]+$'
  ),
  constraint channel_listings_calendar_import_url_http check (
    calendar_import_url is null or calendar_import_url ~* '^https?://[^[:space:]]+$'
  ),
  constraint channel_listings_calendar_export_token_format check (
    calendar_export_token is null or calendar_export_token ~ '^[A-Za-z0-9_-]{32,128}$'
  )
);

comment on table app.channel_listings is
  'Reference fields that tie a room type, or one unit, to its listing on a channel. Phase 1 only stores what the owner types in; nothing is fetched or pushed.';
comment on column app.channel_listings.unit_id is
  'Set when the listing is one particular villa; null when it sells the room type as a whole.';
comment on column app.channel_listings.external_listing_id is 'The channel''s identifier for the listing or hotel.';
comment on column app.channel_listings.external_room_id is
  'The channel''s identifier for a room category inside the listing, where the channel has one.';
comment on column app.channel_listings.calendar_import_url is
  'Address of the channel''s calendar feed for this listing. A reference field: nothing in Phase 1 fetches it.';
comment on column app.channel_listings.calendar_export_token is
  'Unguessable token reserved for this listing''s outgoing calendar feed. No route serves a feed in Phase 1.';
comment on column app.channel_listings.mapping_status is
  'unmapped: recorded, not yet matched to the channel''s listing. mapped: matched. paused: matched, but set aside by the owner.';
comment on column app.channel_listings.last_synced_at is
  'When a sync with the channel last completed for this listing. Nothing in Phase 1 sets it.';
comment on constraint channel_listings_external_listing_url_http on app.channel_listings is
  'Only http and https addresses: the dashboard renders this value as a link.';

create unique index channel_listings_external_identity_key
  on app.channel_listings (channel_id, external_listing_id, external_room_id, unit_id)
  nulls not distinct
  where external_listing_id is not null;

comment on index app.channel_listings_external_identity_key is
  'The same external listing and room cannot be recorded twice for the same unit (or twice with no unit).';

create index channel_listings_channel_id_idx on app.channel_listings (channel_id);
create index channel_listings_room_type_id_idx on app.channel_listings (room_type_id);
create index channel_listings_unit_id_idx on app.channel_listings (unit_id)
  where unit_id is not null;

create table app.sync_runs (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null,
  listing_id uuid,
  direction app.sync_direction not null,
  scope app.sync_scope not null,
  status app.sync_run_status not null default 'queued',
  trigger app.sync_trigger not null,
  started_at timestamptz(3),
  finished_at timestamptz(3),
  items_seen integer not null default 0,
  items_changed integer not null default 0,
  error_message text,
  details jsonb,
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint sync_runs_channel_id_fkey foreign key (channel_id)
    references app.channels (id) on delete restrict,
  constraint sync_runs_listing_id_fkey foreign key (listing_id)
    references app.channel_listings (id) on delete restrict,
  constraint sync_runs_items_seen_check check (items_seen >= 0),
  constraint sync_runs_items_changed_check check (items_changed >= 0),
  constraint sync_runs_finished_after_started check (
    started_at is null or finished_at is null or finished_at >= started_at
  )
);

comment on table app.sync_runs is
  'One attempt to exchange data with a channel: what was tried, when, and how it ended. Nothing in Phase 1 contacts a channel.';
comment on column app.sync_runs.listing_id is 'The listing the run was about; null for a run that covers the whole channel.';
comment on column app.sync_runs.direction is 'inbound: from the channel to this database. outbound: from this database to the channel.';
comment on column app.sync_runs.trigger is 'What started the run.';
comment on column app.sync_runs.items_seen is 'Records examined.';
comment on column app.sync_runs.items_changed is 'Records that led to a change on either side.';
comment on column app.sync_runs.details is 'Free-form diagnostic data for the run.';

create index sync_runs_channel_created_at_idx on app.sync_runs (channel_id, created_at desc);
create index sync_runs_listing_id_idx on app.sync_runs (listing_id) where listing_id is not null;

create table app.sync_events (
  id uuid primary key default gen_random_uuid(),
  sync_run_id uuid not null,
  entity_type text,
  entity_id uuid,
  external_id text,
  action app.sync_event_action not null,
  message text,
  payload jsonb,
  created_at timestamptz(3) not null default now(),
  constraint sync_events_sync_run_id_fkey foreign key (sync_run_id)
    references app.sync_runs (id) on delete cascade
);

comment on table app.sync_events is
  'What a sync run did, record by record. Written once and not edited; deleted only together with its run.';
comment on column app.sync_events.entity_type is 'Local table the event concerns, for example "reservation" or "stay_allocation".';
comment on column app.sync_events.entity_id is 'Id of the local row, when there is one. Not a foreign key: the row may be of any table.';
comment on column app.sync_events.external_id is 'The channel''s identifier for the record.';
comment on column app.sync_events.payload is 'The record as received or sent.';

create index sync_events_sync_run_id_idx on app.sync_events (sync_run_id, created_at);

-- ---------------------------------------------------------------------------
-- Throttling, audit, notifications
-- ---------------------------------------------------------------------------

create table app.rate_limit_hits (
  bucket text not null,
  key_hash text not null,
  window_start timestamptz(3) not null,
  count integer not null default 1,
  constraint rate_limit_hits_pkey primary key (bucket, key_hash, window_start),
  constraint rate_limit_hits_bucket_not_blank check (btrim(bucket) <> ''),
  constraint rate_limit_hits_key_hash_not_blank check (btrim(key_hash) <> ''),
  constraint rate_limit_hits_count_check check (count >= 0)
);

comment on table app.rate_limit_hits is
  'Counters behind sign-in and enquiry throttling: one row per bucket, key and time window. Old windows may be deleted at any time.';
comment on column app.rate_limit_hits.bucket is 'What is being limited, for example "login" or "enquiry".';
comment on column app.rate_limit_hits.key_hash is 'Hash of who is being limited (an account or an address). Never the raw value.';
comment on column app.rate_limit_hits.window_start is 'Start of the fixed time window the count belongs to.';

create index rate_limit_hits_window_start_idx on app.rate_limit_hits (window_start);

create table app.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz(3) not null default now(),
  actor_admin_id uuid,
  actor_label text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  summary text not null,
  before jsonb,
  after jsonb,
  ip_hash text,
  constraint audit_log_actor_admin_id_fkey foreign key (actor_admin_id)
    references app.admin_users (id) on delete restrict,
  constraint audit_log_actor_label_not_blank check (btrim(actor_label) <> ''),
  constraint audit_log_action_not_blank check (btrim(action) <> ''),
  constraint audit_log_entity_type_not_blank check (btrim(entity_type) <> ''),
  constraint audit_log_summary_not_blank check (btrim(summary) <> ''),
  constraint audit_log_ip_hash_format check (
    ip_hash is null or ip_hash ~ '^[A-Za-z0-9+/=_-]{32,128}$'
  )
);

comment on table app.audit_log is
  'Append-only record of who did what. UPDATE and DELETE are refused with SQLSTATE SH003.';
comment on column app.audit_log.id is 'Rises with every entry; the tie-breaker when two entries share a timestamp.';
comment on column app.audit_log.at is 'Start of the transaction that made the change, so an entry and the row it describes carry the same time.';
comment on column app.audit_log.actor_admin_id is 'The dashboard user who acted. Null for website visitors and for the system.';
comment on column app.audit_log.actor_label is 'Who acted, in words that still read correctly after the user is renamed.';
comment on column app.audit_log.action is 'Dotted verb, for example reservation.create or auth.login_failed.';
comment on column app.audit_log.entity_type is 'Kind of record the action touched, for example "reservation".';
comment on column app.audit_log.entity_id is 'Id of that record as text. Not a foreign key: the record may be of any table.';
comment on column app.audit_log.summary is 'One plain sentence for the dashboard.';
comment on column app.audit_log.before is 'The fields that changed, as they were.';
comment on column app.audit_log.after is 'The fields that changed, as they became.';
comment on column app.audit_log.ip_hash is 'Salted SHA-256 of the actor''s address. The address itself is never stored.';

create index audit_log_at_idx on app.audit_log (at desc, id desc);
create index audit_log_entity_idx on app.audit_log (entity_type, entity_id, id desc);
create index audit_log_actor_admin_id_idx on app.audit_log (actor_admin_id, id desc)
  where actor_admin_id is not null;

create function app.audit_log_reject_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log is append-only: % is not allowed.', tg_op
    using errcode = 'SH003',
          hint = 'Record a new entry instead of changing or removing an existing one.',
          schema = 'app',
          table = 'audit_log';
end;
$$;

comment on function app.audit_log_reject_change() is
  'Raises SH003 for every UPDATE or DELETE statement on audit_log, whether or not it would touch a row.';

create trigger audit_log_append_only
  before update or delete on app.audit_log
  for each statement execute function app.audit_log_reject_change();

create table app.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  kind app.notification_kind not null,
  recipient text,
  subject text not null,
  body_text text not null,
  related_type text,
  related_id uuid,
  status app.notification_status not null default 'pending',
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz(3),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  constraint notification_outbox_recipient_required check (
    recipient is not null or status in ('skipped_not_configured', 'failed')
  ),
  constraint notification_outbox_recipient_not_blank check (
    recipient is null or btrim(recipient) <> ''
  ),
  constraint notification_outbox_attempts_check check (attempts >= 0)
);

comment on table app.notification_outbox is
  'Every message the site decided to send, whether or not email is configured. The dashboard reads it to show what was sent, what failed and what was skipped.';
comment on column app.notification_outbox.recipient is
  'Address the message is for. May be null only when the message could not be addressed (skipped_not_configured or failed).';
comment on column app.notification_outbox.related_type is 'Kind of record the message is about: "enquiry" or "reservation".';
comment on column app.notification_outbox.related_id is 'Id of that record. Not a foreign key: the record may be of either table.';
comment on column app.notification_outbox.status is
  'pending: waiting to be sent. sent: handed to the mail server. failed: tried and gave up, see last_error. skipped_not_configured: email is not set up, so nothing was sent.';
comment on column app.notification_outbox.attempts is 'How many times sending was tried.';

create index notification_outbox_status_created_at_idx
  on app.notification_outbox (status, created_at);
create index notification_outbox_related_idx
  on app.notification_outbox (related_type, related_id);

-- ---------------------------------------------------------------------------
-- updated_at on every table whose rows are edited
-- ---------------------------------------------------------------------------

create trigger properties_set_updated_at before update on app.properties
  for each row execute function app.set_updated_at();
create trigger room_types_set_updated_at before update on app.room_types
  for each row execute function app.set_updated_at();
create trigger units_set_updated_at before update on app.units
  for each row execute function app.set_updated_at();
create trigger guests_set_updated_at before update on app.guests
  for each row execute function app.set_updated_at();
create trigger channels_set_updated_at before update on app.channels
  for each row execute function app.set_updated_at();
create trigger admin_users_set_updated_at before update on app.admin_users
  for each row execute function app.set_updated_at();
create trigger enquiries_set_updated_at before update on app.enquiries
  for each row execute function app.set_updated_at();
create trigger reservations_set_updated_at before update on app.reservations
  for each row execute function app.set_updated_at();
create trigger stay_allocations_set_updated_at before update on app.stay_allocations
  for each row execute function app.set_updated_at();
create trigger rate_plans_set_updated_at before update on app.rate_plans
  for each row execute function app.set_updated_at();
create trigger channel_listings_set_updated_at before update on app.channel_listings
  for each row execute function app.set_updated_at();
create trigger sync_runs_set_updated_at before update on app.sync_runs
  for each row execute function app.set_updated_at();
create trigger notification_outbox_set_updated_at before update on app.notification_outbox
  for each row execute function app.set_updated_at();
