# Dashboard: frame, shared kit and conventions

For whoever builds or changes a screen of the owner's dashboard. The frame (sign-in, navigation,
Today, My account) is finished; every other section is a folder you add beside them, built from
the pieces described here. Copy the worked example in section 4 instead of inventing a pattern:
the dashboard should behave the same on every screen.

Read first: `docs/ARCHITECTURE.md` (rules, section 9 for the routes), `docs/NEXT16_NOTES.md`
(sections 2, 3, 4, 8, 9, 13), `docs/DESIGN_SYSTEM.md`, `docs/BOOKING_API.md`,
`docs/PLATFORM_API.md`.

Contents: [1 Where things are](#1-where-things-are) · [2 The rules](#2-the-rules) ·
[3 The frame](#3-the-frame) · [4 Worked example](#4-worked-example-a-list-a-record-a-form) ·
[5 Feedback after a change](#5-feedback-after-a-change) · [6 `src/lib/admin`](#6-srclibadmin) ·
[7 `src/components/admin`](#7-srccomponentsadmin) · [8 Words on screen](#8-words-on-screen) ·
[9 Phones and accessibility](#9-phones-and-accessibility) · [10 Things that will bite](#10-things-that-will-bite) ·
[11 Tests](#11-tests)

## 1. Where things are

```
src/app/admin/
  layout.tsx              title pattern and "noindex" for everything under /admin. Draws nothing.
  error.tsx               shown when the sign-in page or the frame itself fails
  login/                  /admin/login: page, form, sign-in action          (owner: frame)
  (dashboard)/            a route group: it adds nothing to the address
    layout.tsx            THE FRAME: rail, top bar, menu, bottom bar, <main id="main">
    page.tsx              /admin: Today
    account/              /admin/account: own details, change password
    error.tsx             a fault inside a signed-in screen (the menu stays)
    not-found.tsx         "This page is not in the dashboard" (inside the frame)
    [...missing]/page.tsx answers every /admin address that no section claims
    enquiries/            /admin/enquiries, /admin/enquiries/[id]            (owner: records)
    guests/  villas/  rates/  channels/  notifications/  confirm/  audit/  settings/
    reservations/         /admin/reservations, /new, /[id]                   (owner: bookings)
    calendar/             /admin/calendar
src/components/admin/     shared components (section 7)
src/lib/admin/            shared helpers and read-only queries (section 6)
```

- **The sign-in page is outside the group**, so the frame does not wrap it. Every signed-in screen
  is a folder **inside `src/app/admin/(dashboard)/`**. The group's name never appears in an
  address: `(dashboard)/enquiries/[id]/page.tsx` is `/admin/enquiries/[id]`.
- You own your section's folder and everything in it (`page.tsx`, `actions.ts`, small components
  used only there). Do not edit `(dashboard)/layout.tsx`, `src/components/admin` or
  `src/lib/admin`; if something is missing there, say so in your report.
- **Navigation is already complete.** Every route of `docs/ARCHITECTURE.md` section 9 has its
  item in `src/lib/admin/nav.ts`. A section that is not built yet answers 404 inside the frame
  (the `[...missing]` page); the moment your folder exists, it wins. You never need to touch the
  navigation. Should a new section ever be added: one object in `ADMIN_NAV` (key, label, href,
  icon, optional `ownerOnly`), nothing else; the rail, the phone menu and the "current page"
  marking all read that list. `QUICK_NAV_KEYS` names the four items of the phone's bottom bar.
- A section's own read-only list queries that the booking core does not provide go in
  `src/lib/admin/<section>.ts` (tagged-template SQL, schema-qualified, no string building, one
  query per list; `docs/DATABASE.md` section 10). `src/lib/admin/today.ts` and `audit-log.ts`
  are the models.

Links that Today and the frame already point at, with the query parameters they use. Keep these
names when you build the page:

| Link                                                 | Expected meaning                                      |
| ---------------------------------------------------- | ----------------------------------------------------- |
| `/admin/enquiries?status=new`                        | Enquiries filtered by one status (the enum value)     |
| `/admin/enquiries/[id]`                              | One enquiry, by id                                    |
| `/admin/reservations?status=tentative`               | Bookings filtered by one status (also `checked_in`)   |
| `/admin/reservations/new`                            | The form for a new booking                            |
| `/admin/reservations/[id]`                           | One booking, by id                                    |
| `/admin/calendar`                                    | The calendar, opening on today                        |
| `/admin/notifications`                               | Notices; Today links here when some could not be sent |
| `/admin/villas`, `/admin/settings`, `/admin/confirm` | Linked from the first-run steps on Today              |

## 2. The rules

1. **Every page calls `requireAdmin('/admin/its/own/path')` first**, and every Server Action and
   Route Handler checks the session itself. The frame's layout also checks, and `src/proxy.ts`
   redirects visitors without a cookie, but those are conveniences: a layout is not re-run on
   navigation and does not protect the pages under it. Owner-only pages call `requireOwner(...)`.
   Never put either in a `try/catch`: they redirect by throwing.
2. **Write actions with `adminAction` (or `ownerAction`)**. The wrapper does the session check, the
   actor and address hash for the audit log, Zod validation, the confirmation step, error mapping
   and revalidation, in the right order (section 6.1). An action that cannot use it must do all of
   that by hand.
3. **Validate every input with Zod at the boundary.** Form fields through `src/lib/admin/fields.ts`
   (ids as UUIDs, dates as real calendar days, numbers as numbers). URL parameters through
   `src/lib/admin/list-params.ts`, which returns a clean value or nothing.
4. **Never trust a hidden field.** A hidden `id` says which record the form is about; the action
   validates it and the booking core reads the record again. Who is acting comes from the
   session (`context.actor`), never from the form.
5. **The booking core decides.** Call its functions, pass `actor` and `ipHash` to every one, and
   let its typed errors reach the wrapper. Never write to `app.stay_allocations`,
   `app.reservations` or `app.enquiries` yourself.
6. **Pages are server components** that read through the booking core. Forms post to Server
   Actions and work without JavaScript. Lists are filtered and paged through the address.
7. **After a change the screen shows the truth and says what happened** (section 5).
8. **Plain words** (section 8): Villa, Guest, Enquiry, Booking, Blocked dates. No table names, no
   enum codes. A status is always a badge with words and an icon.
9. **Every hard-to-undo action asks first** and says what will happen (`ConfirmSubmit`, with
   `{ confirm: true }` on the action).
10. **No OTA connection, no payments.** Channels show "Not connected" (`ChannelLinkBadge`); there
    is no badge for "connected" and no button may say connect, sync or import. A payment status is
    the owner's own note: show `PAYMENT_RECORD_NOTE` wherever it can be changed.
11. **Nothing secret on screen**: no password hashes, no address hashes (`listAuditLog` does not
    even select them), and pass only the fields a client component needs.

## 3. The frame

`(dashboard)/layout.tsx` renders `AdminFrame` with the signed-in person's name and role and the
count of new enquiries.

- **From 1024 px:** a night rail on the left (logo, every section in five groups, the person
  signed in, "Sign out", "Sign out everywhere"), and the page on a day sheet beside it.
- **Below 1024 px:** a top bar (logo, Menu) and a bar at the bottom with Today, Enquiries,
  Bookings, Calendar and More. Menu and More open the same full-screen menu. It is a modal dialog
  with JavaScript and a `:target` panel without, so it always works.
- The page renders inside `<main id="main" tabIndex={-1}>`, the target of the root skip link.
  **Do not render another `<main>`.** Start every page with `PageHeader` (it holds the `h1`).
- **Titles:** export `metadata = { title: 'Enquiries' }`; the tab reads "Enquiries | Siri
  Homestay dashboard". Everything under `/admin` is `noindex` and never cached.
- **Current page:** the navigation marks the open page with `aria-current="page"` and, on a
  deeper page (`/admin/reservations/123`), its section with `aria-current="true"`.
- **The count beside Enquiries** is read in the layout. It follows every action made with the
  wrapper (which revalidates `/admin` as a layout), and `RefreshOnReturn` fetches the open page
  again when someone comes back to a tab that was hidden for 90 seconds or more.
- **Signed out:** a page load without a session goes to `/admin/login?next=...` (the proxy), and
  after signing in the person lands where they were going (`safeNextPath` checks the value). A
  session that was ended from elsewhere (password changed, "Sign out everywhere") is sent to sign
  in by this layout, which is not told the address: signing in then leads to Today. The layout
  already reads an `x-request-path` request header for this; it starts working the day
  `src/proxy.ts` forwards one.
- **Errors:** a page that throws shows `(dashboard)/error.tsx` inside the frame. A record that
  does not exist: call `notFound()` (see `loadEnquiry` in section 4.2); the frame's own
  "not found" screen is shown with status 404.
- **`loading.tsx`: do not add one for the whole group, and think before adding one to a section.**
  With a loading file the response starts streaming at once: `notFound()` then answers 200
  instead of 404, a redirect becomes a client-side one, and the address changes before the page
  exists (`docs/NEXT16_NOTES.md` section 9). It suits a list that is slow; it does not suit a
  record page. The navigation already shows a small arc beside a link whose page takes a moment.

## 4. Worked example: a list, a record, a form

Enquiries, as the pattern for every section. The three files below were run against the demo data
before being pasted here.

### 4.1 A list with filters and paging: `(dashboard)/enquiries/page.tsx`

```tsx
import { Inbox } from 'lucide-react';
import type { Metadata } from 'next';
import { FilterBar, FilterTabs } from '@/components/admin/filter-bar';
import { ListTable } from '@/components/admin/list-table';
import { PageHeader } from '@/components/admin/page-header';
import { RelativeTime } from '@/components/admin/relative-time';
import { RowLink } from '@/components/admin/row-link';
import { EnquiryStatusBadge } from '@/components/admin/status-badge';
import { StayDates } from '@/components/admin/stay-dates';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { DateField, Input } from '@/components/ui/input';
import type { TableColumn } from '@/components/ui/table';
import { formatGuestCount } from '@/lib/admin/format';
import { ENQUIRY_STATUS_LABELS } from '@/lib/admin/labels';
import {
  choiceFilter,
  countActiveFilters,
  dateFilter,
  hrefWithQuery,
  pageHrefBuilder,
  parsePagination,
  textFilter,
  type ListPageProps,
} from '@/lib/admin/list-params';
import { requireAdmin } from '@/lib/auth/guards';
import { countEnquiriesByStatus, listEnquiries } from '@/lib/booking';
import { ENQUIRY_STATUSES, type EnquiryListItem } from '@/lib/booking/types';
import { addDays } from '@/lib/dates';

export const metadata: Metadata = { title: 'Enquiries' };

const PATH = '/admin/enquiries';

const columns: ReadonlyArray<TableColumn<EnquiryListItem>> = [
  {
    key: 'guest',
    header: 'Guest',
    rowHeader: true,
    cell: (enquiry) => <RowLink href={`${PATH}/${enquiry.id}`}>{enquiry.guest.fullName}</RowLink>,
  },
  {
    key: 'stay',
    header: 'Stay asked for',
    cell: (enquiry) => (
      <StayDates checkIn={enquiry.checkIn} checkOut={enquiry.checkOut} layout="stacked" />
    ),
  },
  {
    key: 'party',
    header: 'Guests',
    cell: (enquiry) => formatGuestCount(enquiry.adults, enquiry.children),
  },
  {
    key: 'status',
    header: 'Status',
    cell: (enquiry) => <EnquiryStatusBadge status={enquiry.status} />,
  },
  {
    key: 'received',
    header: 'Received',
    cell: (enquiry) => <RelativeTime at={enquiry.createdAt} />,
  },
];

export default async function EnquiriesPage({ searchParams }: ListPageProps) {
  // 1. Signed in? Always first, with this page's own path.
  await requireAdmin(PATH);

  // 2. The address is the filter. Each helper returns a clean value or nothing.
  const params = await searchParams;
  const status = choiceFilter(params, 'status', ENQUIRY_STATUSES);
  const q = textFilter(params, 'q');
  const from = dateFilter(params, 'from');
  const to = dateFilter(params, 'to');
  const filters = { status, q, from, to };

  // 3. One page of rows from the booking core, and the counts for the tabs.
  const [list, counts] = await Promise.all([
    listEnquiries({
      status,
      search: q,
      checkInFrom: from,
      // The core's range ends before `checkInTo`; the form's "to" is the last day wanted.
      checkInTo: to ? addDays(to, 1) : undefined,
      ...parsePagination(params),
    }),
    countEnquiriesByStatus(),
  ]);

  return (
    <>
      <PageHeader
        title="Enquiries"
        description="Requests sent from the website. An enquiry never holds a villa: answer it, then turn it into a booking."
      />

      <div className="flex flex-col gap-5">
        <FilterTabs
          label="Enquiries by status"
          tabs={[
            {
              key: 'all',
              label: 'All',
              href: hrefWithQuery(PATH, { ...filters, status: undefined }),
              current: !status,
            },
            ...ENQUIRY_STATUSES.map((value) => ({
              key: value,
              label: ENQUIRY_STATUS_LABELS[value].label,
              href: hrefWithQuery(PATH, { ...filters, status: value }),
              count: counts[value],
              current: status === value,
            })),
          ]}
        />

        <FilterBar
          action={PATH}
          label="Filter enquiries"
          activeCount={countActiveFilters({ q, from, to })}
          keep={{ status }}
        >
          <Field label="Name, phone, email or reference">
            <Input name="q" type="search" defaultValue={q ?? ''} />
          </Field>
          <Field label="Arriving from">
            <DateField name="from" defaultValue={from ?? ''} />
          </Field>
          <Field label="Arriving up to">
            <DateField name="to" defaultValue={to ?? ''} />
          </Field>
        </FilterBar>

        <ListTable
          caption="Enquiries"
          list={list}
          columns={columns}
          rowKey={(enquiry) => enquiry.id}
          hrefFor={pageHrefBuilder(PATH, filters)}
          empty={
            countActiveFilters(filters) > 0 ? (
              <EmptyState
                icon={<Inbox />}
                title="No enquiry matches these filters"
                action={
                  <ButtonLink href={PATH} variant="secondary">
                    Clear the filters
                  </ButtonLink>
                }
              >
                Try a different status, a shorter name, or wider dates.
              </EmptyState>
            ) : (
              <EmptyState icon={<Inbox />} title="No enquiries yet">
                When a guest sends the form on the website, the enquiry appears here and on Today.
              </EmptyState>
            )
          }
        />
      </div>
    </>
  );
}
```

What to take from it:

- The page's state is its address: `?status=new&q=rao&from=2027-02-01&page=2`. It can be
  bookmarked, and Back returns to the previous filter. Nothing is kept in client state.
- `FilterBar` is a GET form (`next/form`): it needs no action and no JavaScript. `page` is not
  one of its fields, so a new filter starts on the first page. `keep` carries the tab across.
- `FilterTabs` are plain links with counts; build each address with `hrefWithQuery`.
- `ListTable` shows "Showing 26 to 50 of 132", the table (cards below 768 px) and the page links.
  Two empty states: one for "nothing matches", one for "nothing yet"; both say what to do.
- Mark the naming column `rowHeader: true` and put a `RowLink` in it.
- A bad value in the address never causes an error: it is ignored.

### 4.2 A record page: `(dashboard)/enquiries/[id]/page.tsx`

```tsx
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ActionForm, FormActions } from '@/components/admin/action-form';
import { AuditTrail } from '@/components/admin/audit-trail';
import { ConfirmSubmit } from '@/components/admin/confirm-submit';
import { DefinitionList } from '@/components/admin/definition-list';
import { TextAreaField } from '@/components/admin/form-fields';
import { GuestContact } from '@/components/admin/guest-contact';
import { PageHeader } from '@/components/admin/page-header';
import { RelativeTime } from '@/components/admin/relative-time';
import { SectionCard } from '@/components/admin/section-card';
import { EnquiryStatusBadge } from '@/components/admin/status-badge';
import { StayDates } from '@/components/admin/stay-dates';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatGuestCount, formatVillaCount } from '@/lib/admin/format';
import type { RecordPageProps } from '@/lib/admin/list-params';
import { requireAdmin } from '@/lib/auth/guards';
import {
  canTransitionEnquiry,
  getEnquiry,
  isBookingError,
  type EnquiryDetail,
} from '@/lib/booking';
import { todayInTimeZone } from '@/lib/dates';
import { addNote, declineEnquiry, markContacted } from './actions';

export const metadata: Metadata = { title: 'Enquiry' };

const LIST = '/admin/enquiries';

/** The enquiry, or the dashboard's "not found" screen for an id that is malformed or unknown. */
async function loadEnquiry(id: string): Promise<EnquiryDetail> {
  try {
    return await getEnquiry(id);
  } catch (error) {
    if (isBookingError(error) && (error.kind === 'not_found' || error.kind === 'validation')) {
      notFound();
    }
    throw error;
  }
}

export default async function EnquiryPage({ params }: RecordPageProps) {
  // The id is used before the check only to say where to come back to after signing in.
  const { id } = await params;
  await requireAdmin(`${LIST}/${id}`);
  const enquiry = await loadEnquiry(id);
  const today = todayInTimeZone();

  return (
    <>
      <PageHeader
        back={{ href: LIST, label: 'Enquiries' }}
        eyebrow="Enquiry"
        title={enquiry.reference}
        status={<EnquiryStatusBadge status={enquiry.status} />}
        description={`From ${enquiry.guest.fullName}.`}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-6">
          <SectionCard title="What the guest asked for">
            <DefinitionList
              items={[
                {
                  label: 'Stay',
                  value: (
                    <StayDates
                      checkIn={enquiry.checkIn}
                      checkOut={enquiry.checkOut}
                      today={today}
                    />
                  ),
                },
                { label: 'Guests', value: formatGuestCount(enquiry.adults, enquiry.children) },
                { label: 'Villas', value: formatVillaCount(enquiry.unitsRequested) },
                { label: 'Message', value: enquiry.message },
                { label: 'Received', value: <RelativeTime at={enquiry.createdAt} /> },
              ]}
            />
          </SectionCard>

          <SectionCard title="Guest">
            <p className="font-semibold">{enquiry.guest.fullName}</p>
            <GuestContact phone={enquiry.guest.phone} email={enquiry.guest.email} />
          </SectionCard>

          <SectionCard title="Notes" description="Only people who use the dashboard see these.">
            {enquiry.internalNotes ? (
              <p className="mb-5 text-sm whitespace-pre-line">{enquiry.internalNotes}</p>
            ) : null}
            <ActionForm action={addNote} hiddenFields={{ id: enquiry.id }}>
              <TextAreaField name="note" label="Add a note" rows={3} required />
              <FormActions>
                <SubmitButton variant="secondary">Add note</SubmitButton>
              </FormActions>
            </ActionForm>
          </SectionCard>
        </div>

        <div className="flex flex-col gap-6">
          <SectionCard title="What next?">
            <div className="flex flex-col gap-4">
              {canTransitionEnquiry(enquiry.status, 'contacted') ? (
                <ActionForm action={markContacted} hiddenFields={{ id: enquiry.id }}>
                  <FormActions>
                    <SubmitButton>Mark as contacted</SubmitButton>
                  </FormActions>
                </ActionForm>
              ) : null}
              {canTransitionEnquiry(enquiry.status, 'declined') ? (
                <ActionForm action={declineEnquiry} hiddenFields={{ id: enquiry.id }}>
                  <FormActions>
                    <ConfirmSubmit
                      title={`Decline enquiry ${enquiry.reference}?`}
                      description="It moves out of the list of enquiries to answer. The guest is not told by the website: let them know yourself."
                      confirmLabel="Yes, decline it"
                      cancelLabel="No, keep it"
                    >
                      Decline
                    </ConfirmSubmit>
                  </FormActions>
                </ActionForm>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard title="History">
            <AuditTrail entries={enquiry.auditTrail} />
          </SectionCard>
        </div>
      </div>
    </>
  );
}
```

What to take from it:

- A malformed id and an unknown id both end in `notFound()`: the frame's own screen, status 404.
- Which buttons exist comes from the booking core's status tables (`canTransitionEnquiry`), the
  same tables the server enforces. A button the status does not allow is not drawn; if the status
  changed meanwhile, the action still answers with a clear message.
- One form per action, each with its own `ActionForm`. The id travels as a hidden field.
- A value that is missing (`enquiry.message` null) shows "Not recorded", not a gap.
- Bookings and enquiries carry their own `auditTrail`. For a guest, a villa, a rate or a set of
  blocked dates use `listRecordHistory('guest', guest.id)`.

### 4.3 The actions: `(dashboard)/enquiries/[id]/actions.ts`

```ts
'use server';

import { z } from 'zod';
import { adminAction, saved, savedAndGo } from '@/lib/admin/action';
import { formId, formText } from '@/lib/admin/fields';
import { addEnquiryNote, setEnquiryStatus } from '@/lib/booking';

const LIST = '/admin/enquiries';

/** Adds a private note. Stays on the page; the form empties itself. */
export const addNote = adminAction(
  z.object({
    id: formId('the enquiry'),
    note: formText({ label: 'a note', max: 2000 }),
  }),
  async (input, { actor, ipHash }) => {
    await addEnquiryNote(input.id, input.note, actor, ipHash);
    return saved('Note added.');
  },
);

/** Records that the guest has been answered. */
export const markContacted = adminAction(
  z.object({ id: formId('the enquiry') }),
  async (input, { actor, ipHash }) => {
    await setEnquiryStatus(input.id, 'contacted', actor, ipHash);
    return saved('Marked as contacted.');
  },
);

/** Declines the enquiry and returns to the list. Hard to notice afterwards, so it asks first. */
export const declineEnquiry = adminAction(
  z.object({ id: formId('the enquiry') }),
  async (input, { actor, ipHash }) => {
    const enquiry = await setEnquiryStatus(input.id, 'declined', actor, ipHash);
    return savedAndGo(LIST, `Enquiry ${enquiry.reference} was declined.`);
  },
  { confirm: true },
);
```

What to take from it:

- The file starts with `'use server'`; each export is the function `adminAction` returns.
- No `try/catch`: `NotFoundError`, `ValidationError`, `InvalidTransitionError`,
  `UnitUnavailableError` and `ConflictError` thrown by the booking core become a message on the
  form (section 5). The handler only describes success.
- `saved(...)` stays on the page. `savedAndGo(path, message)` redirects and the message appears
  once on the next page. `{ confirm: true }` pairs with `ConfirmSubmit`.
- A bigger form (a new booking) is the same thing with more fields:

  ```ts
  const schema = z.object({
    guest: z.object({
      fullName: formText({ label: "the guest's name", min: 2, max: 120 }),
      phone: formOptionalText({ label: 'a phone number', max: 32 }),
      email: formOptionalText({ label: 'an email address', max: 254 }),
    }),
    checkIn: formDate('the arrival date'),
    checkOut: formDate('the day of leaving'),
    adults: formWholeNumber({ label: 'the number of adults', min: 1, max: 40 }),
    children: formWholeNumber({ label: 'the number of children', min: 0, max: 40 }),
    unitIds: formUnitIds(),
    channelCode: formText({ label: 'where the booking came from', max: 40 }),
    status: formChoice(INITIAL_RESERVATION_STATUSES, 'a status'),
    quotedTotalMinor: formOptionalRupees({ label: 'the amount quoted' }),
    notes: formOptionalText({ label: 'the notes', max: 4000 }),
  });

  export const createBooking = adminAction(schema, async (input, { actor, ipHash }) => {
    const booking = await createReservation(input, actor, ipHash);
    return savedAndGo(
      `/admin/reservations/${booking.id}`,
      `Booking ${booking.reference} was created.`,
    );
  });
  ```

  with fields named after the schema, dots included:

  ```tsx
  <ActionForm action={createBooking}>
    <TextField name="guest.fullName" label="Guest's name" required autoComplete="off" />
    <TextField name="guest.phone" label="Phone" type="tel" inputMode="tel" optional />
    <DateInputField name="checkIn" label="Arriving" defaultValue={today} />
    <DateInputField name="checkOut" label="Leaving" defaultValue={addDays(today, 1)} />
    <NumberField
      name="adults"
      label="Adults"
      itemLabel="adults"
      defaultValue={2}
      min={1}
      max={40}
    />
    <CheckboxGroupField
      name="unitIds"
      legend="Which villas?"
      options={units.map((unit) => ({ value: unit.id, label: unit.name }))}
    />
    <TextField
      name="quotedTotalMinor"
      label="Amount quoted, in rupees"
      inputMode="decimal"
      optional
    />
    <FormActions>
      <SubmitButton>Create booking</SubmitButton>
      <ButtonLink href="/admin/reservations" variant="quiet">
        Cancel
      </ButtonLink>
    </FormActions>
  </ActionForm>
  ```

  A field's `name` is its path in the schema and the key of its error. The booking core reports
  `guest.phone` and `unitIds.0`; they land under the fields `guest.phone` and `unitIds`.

## 5. Feedback after a change

Every action ends in one of five ways. All of them work with and without JavaScript.

| Outcome            | The handler                                                            | What the person sees                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Done, stay here    | `return saved('Note added.')`                                          | A green notice at the top of the form, announced; the form returns to the record's values; the whole dashboard is rendered afresh                                                                               |
| Done, go elsewhere | `return savedAndGo(path, message)`                                     | The other page, with the message once at the top under its header (`PageHeader` shows it), announced                                                                                                            |
| Refused by a rule  | the booking core throws; or `return refused(message, { fieldErrors })` | A red notice at the top that takes the focus: what happened, that nothing was saved, what to do. Each field message under its field and listed (linked) in the notice. What was typed is kept, except passwords |
| Needs a yes        | `{ confirm: true }` and no yes yet                                     | With JavaScript: a dialog before anything is posted. Without: the page comes back with the question and the two answers in place of the button. Nothing changed                                                 |
| The website failed | anything else thrown                                                   | A red notice: something went wrong, check what is recorded, and a six-character reference. The same reference and the error are in the server log                                                               |

How each of the booking core's errors is worded (`describeBookingError`, unit-tested):

| Error                    | Message on the form                                                                                                                                    | `state.code`         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| `ValidationError`        | "Nothing was saved yet. Please check the details marked below and try again." Field messages go under their fields                                     | `validation`         |
| `NotFoundError`          | "That booking could not be found. It may have been removed, or this page is out of date. Go back to the list and open it again."                       | `not_found`          |
| `UnitUnavailableError`   | "Villa 3 is not free for Mon 1 Mar to Thu 4 Mar 2027. Nothing was saved. Choose another villa or change the dates." Then one line per thing in the way | `unit_unavailable`   |
| `InvalidTransitionError` | "This booking is now "Checked in", so it cannot be changed to "No-show". From "Checked in" it can only become "Checked out". Nothing was changed: ..." | `invalid_transition` |
| `ConflictError`          | The core's own sentence, with "reservation" read as "booking". For a villa that still holds stays: one line per stay                                   | the conflict's code  |

`state.code` lets a form react to one refusal in particular. Example: when taking a villa out of
service answers `unit_has_future_allocations`, show a checkbox "Take it out of service anyway"
(`useActionForm().state.code` in a small client component) and post `allowExistingAllocations`.

**The message that survives a redirect** is a signed, HttpOnly cookie (`sh_flash`, path `/admin`,
30 seconds). `PageHeader` reads it and shows it. A page cannot delete a cookie while it renders,
so "shown once" is kept this way: the browser notes the message's id in a second cookie
(`sh_flash_seen`) as soon as it has shown it, and the server skips a message with that id.
Without JavaScript a message can appear a second time if another page is opened within its 30
seconds. The next action always clears it.

## 6. `src/lib/admin`

Import each module by its own path. "Server" modules are marked `server-only`; "pure" ones can be
imported anywhere, client components included.

### 6.1 `action.ts` (server)

| Export                                                | What it does                                                                                                                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adminAction(schema, handler, options?)`              | Makes a Server Action `(previousState, formData) => Promise<FormState>`. Order: `requireAdmin()`; owner check; actor and address hash; Zod; confirmation; clear an old flash; handler; revalidate |
| `ownerAction(schema, handler, options?)`              | The same, for the owner only. A manager gets "Only the owner can do this. ..." (`code: 'not_allowed'`) and nothing is read or changed                                                             |
| `saved(message)`                                      | Outcome: done, stay on the page                                                                                                                                                                   |
| `savedAndGo(to, message?, tone?)`                     | Outcome: done, redirect. `to` must be a dashboard path (anything else leads to `/admin`). `tone`: `success` (default), `info`, `warning`                                                          |
| `refused(message, { fieldErrors?, details?, code? })` | Outcome: nothing changed, for a reason the booking core does not know (a `UserChangeResult` that is not ok, a rule of the page)                                                                   |
| `ActionContext`                                       | What the handler gets: `admin` (the `AdminUser`), `actor`, `ipHash`, `audit` (`{ actor, ipHash }`, the `ChangeContext` of `src/lib/auth/users`), `formData`                                       |
| `AdminActionOptions`                                  | `ownerOnly`, `confirm` (needs the field `confirmed`, which `ConfirmSubmit` posts), `sensitive` (field names never echoed back; anything named like a password never is)                           |
| `FormAction`, `ActionOutcome`, `CONFIRM_FIELD`        | Types, and the name of the confirmation field                                                                                                                                                     |

The handler may call `redirect()` or `notFound()` itself; they pass through. After `saved` and
`savedAndGo` the wrapper calls `revalidatePath('/admin', 'layout')`: every dashboard screen and
the frame's counts are read again. You do not call `revalidatePath` yourself.

### 6.2 `fields.ts` (pure): Zod pieces for form fields

Labels are written to follow "Enter ..." or "Choose ...".

| Export                                                        | Gives                                                          | Refusal reads                                           |
| ------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- |
| `formText({ label, min?, max })`                              | trimmed text                                                   | "Enter a name."                                         |
| `formOptionalText({ label, max })`                            | trimmed text, or `null` when empty                             | "Keep the notes to 4000 characters or fewer."           |
| `formWholeNumber({ label, min, max })`                        | a number (digits only: no `1e3`, no `2.5`)                     | "Enter the number of adults as a whole number."         |
| `formOptionalWholeNumber(...)`                                | a number or `null`                                             | as above                                                |
| `formDate(label)`, `formOptionalDate(label)`                  | `'YYYY-MM-DD'`, a real day (or `null`)                         | "Choose the arrival date."                              |
| `formId(label)`, `formOptionalId(label)`                      | a lower-case UUID (or `null`)                                  | "Choose the booking."                                   |
| `formUnitIds()`                                               | 1 to 20 distinct villa ids, from checkboxes sharing one name   | "Choose at least one villa."                            |
| `formCheckbox()`                                              | `true` when ticked                                             |                                                         |
| `formChoice(values, label)`, `formOptionalChoice(...)`        | one of `values` (or `null`)                                    | "Choose a status."                                      |
| `formRupees({ label, maxMinor? })`, `formOptionalRupees(...)` | whole paise from "12000", "12,000", "Rs 12,000.50" (or `null`) | "Enter the amount quoted in rupees, using digits only." |
| `rupeesToMinor(text)`, `MAX_AMOUNT_MINOR`                     | the conversion itself (no floating point); the column's limit  |                                                         |

For anything else, use the booking core's own blocks from `@/lib/booking/validation`
(`optionalEmail()`, `optionalPhone()`, `hyphenCode()`), wrapped in `z.preprocess` when "not
posted" should mean "empty".

### 6.3 `form-state.ts` and `form-data.ts` (pure)

`FormState` is `{ ok, message, details, fieldErrors, values, code, needsConfirmation }`:

| Field               | Meaning                                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ok`                | `true` only after an action that succeeded and stayed on the page                                                          |
| `message`           | One or two sentences for the top of the form; `''` when there is nothing to say                                            |
| `details`           | Extra lines under the message (each booking in the way)                                                                    |
| `fieldErrors`       | Messages by field name; nested and numbered names are dotted (`guest.phone`, `unitIds.0`)                                  |
| `values`            | What was posted, by field name, after a refusal. Never a password                                                          |
| `code`              | `validation`, `not_found`, `unit_unavailable`, `invalid_transition`, `not_allowed`, `refused`, `fault`, or a conflict code |
| `needsConfirmation` | The action wants a yes; nothing was changed                                                                                |

| Export                                                                | Use                                                                                            |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `IDLE_FORM_STATE`                                                     | The state before any submission                                                                |
| `valueOf(state, name, fallback)`                                      | What to put in a field: the posted value after a refusal, else `fallback` (the record's value) |
| `valuesOf(state, name, fallback)`, `checkedOf(state, name, fallback)` | The same for a set of checkboxes and for one checkbox                                          |
| `errorFor(state, name)`, `errorsFor(state, name)`                     | The message(s) of a field, including its numbered parts (`unitIds.0` under `unitIds`)          |
| `listFieldErrors(state)`, `wasRefused(state)`                         | For a custom summary                                                                           |
| `successState`, `failureState`, `confirmationState`                   | Builders, for an action that cannot use the wrapper                                            |
| `formDataToObject(formData)`                                          | The posted form as the object a schema validates (dotted names nested, repeats as arrays)      |
| `formValuesForRefill(formData, sensitive?)`                           | The posted values to echo back, without passwords                                              |

You rarely call these: the field components of section 7.2 do.

### 6.4 `list-params.ts` (pure): the address of a list

| Export                                                                        | What it does                                                                                                                                                    |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ListPageProps`, `RecordPageProps`, `SearchParams`                            | Prop types for a list page and a `[id]` page (see section 10 for why not `PageProps<...>`)                                                                      |
| `textFilter(params, name, max = 100)`                                         | Search text, trimmed, control characters removed, cut to `max`                                                                                                  |
| `choiceFilter(params, name, allowed)`                                         | One of `allowed`, else `undefined`                                                                                                                              |
| `choicesFilter(params, name, allowed)`                                        | Several of `allowed` (`?status=new&status=contacted`)                                                                                                           |
| `dateFilter(params, name)`                                                    | A real `'YYYY-MM-DD'`, else `undefined`                                                                                                                         |
| `idFilter(params, name)`, `flagFilter(params, name)`                          | A UUID; a ticked box                                                                                                                                            |
| `firstParam`, `allParams`                                                     | The raw first value, or all values, trimmed                                                                                                                     |
| `parsePagination(params, { defaultSize?, maxSize?, pageParam?, sizeParam? })` | `{ page, pageSize }` from `?page=&size=`: page from 1 (at most 10,000), size 25 by default, never above 100. Spread it into a list function of the booking core |
| `hrefWithQuery(path, query)`                                                  | A path with a query string; empty values left out, arrays repeated                                                                                              |
| `pageHrefBuilder(path, filters, pageParam?)`                                  | The `hrefFor` of `Pagination`: the filters plus the page (page 1 has no `page`)                                                                                 |
| `describePage(list)`                                                          | "Showing 26 to 50 of 132"                                                                                                                                       |
| `countActiveFilters(filters)`                                                 | How many filters are on                                                                                                                                         |

### 6.5 `format.ts` (pure): how things are written

| Export                                           | Example                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `formatMoney(minor, currency?)`                  | `1200000` is "Rs 12,000"; `12000000` is "Rs 1,20,000"; `1250050` is "Rs 12,500.50". Integer arithmetic only; the same form as the emails      |
| `minorToRupeesInput(minor)`                      | `1250050` is "12500.50": the `defaultValue` of an amount field                                                                                |
| `formatStay(checkIn, checkOut)`                  | "Fri 12 Feb to Sun 14 Feb 2027, 2 nights"                                                                                                     |
| `formatGuestCount(adults, children)`             | "2 adults, 1 child"                                                                                                                           |
| `formatVillaCount(n)`, `formatVillaNames(units)` | "2 villas"; "Villa 1 and Villa 3"                                                                                                             |
| `telHref(phone)`, `mailtoHref(email)`            | `tel:+919876543210`; `mailto:...`; `null` when the value cannot be dialled or is not one plain address                                        |
| `formatRelativeDay(date, today)`                 | "today", "tomorrow", "in 5 days", "5 days ago": calendar days, so it changes at midnight at the property                                      |
| `formatRelativeTime(instant, now, timeZone?)`    | "just now", "25 minutes ago", "3 hours ago", "yesterday, 21:40", "3 days ago", "4 Nov 2026". "Today" and "yesterday" are days in Asia/Kolkata |
| `formatWaiting(since, now)`                      | "25 minutes", "9 hours", "2 days": elapsed time                                                                                               |
| `formatExactTime(instant)`                       | "12 Nov 2026, 14:05" at the property                                                                                                          |

Stay dates and their arithmetic stay in `src/lib/dates.ts`.

### 6.6 `labels.ts` (pure): the fixed wording

| Table                                          | Codes and words                                                                                                                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENQUIRY_STATUS_LABELS`                        | new "New" · contacted "Contacted" · converted "Booked" · declined "Declined" · spam "Spam" · closed "Closed"                                                                            |
| `BOOKING_STATUS_LABELS`                        | tentative "Tentative" · confirmed "Confirmed" · checked_in "Checked in" · checked_out "Checked out" · cancelled "Cancelled" · no_show "No-show"                                         |
| `PAYMENT_STATUS_LABELS`, `PAYMENT_RECORD_NOTE` | not_requested "Not requested" · pending "Payment pending" · paid "Paid" · refunded "Refunded"; and the sentence "This is a note you keep. The website does not take or check payments." |
| `NOTICE_STATUS_LABELS`, `NOTICE_KIND_LABELS`   | pending "Waiting to be sent" · sent "Sent" · failed "Could not be sent" · skipped_not_configured "Not sent: email is not set up"; and the four kinds of notice in words                 |
| `VILLA_STATUS_LABELS`                          | active "In service" · out_of_service "Out of service"                                                                                                                                   |
| `RATE_STATUS_LABELS`, `RATE_BASIS_LABELS`      | draft "Draft" · current "Current"; "Per person, per night" · "Per villa, per night"                                                                                                     |
| `CHANNEL_LINK_LABELS`, `CHANNEL_KIND_LABELS`   | not_connected "Not connected" · not_applicable "No connection needed". There is no "connected"                                                                                          |
| `HOLD_KIND_LABELS`                             | reservation "Booking" · block "Blocked dates" · external_hold "Held by another calendar"                                                                                                |
| `ROLE_LABELS`, `RECORD_KIND_LABELS`            | "Owner", "Manager"; `reservation` "Booking", `unit` "Villa", `rate_plan` "Rate", ...                                                                                                    |
| `HISTORY_GROUPS`                               | `{ prefix, label }` pairs for the History filter: `reservation.` "Bookings", `auth.` "Signing in and out", ...                                                                          |

Each status entry is `{ label, tone, meaning }`; `meaning` is one sentence for a tooltip or a
legend. Functions: `actionLabel('reservation.cancel')` gives "Booking cancelled";
`recordKindLabel('unit')` gives "Villa"; `statusLabelOf(table, code)` gives the label, in words
even for a code the table does not know.

### 6.7 `audit-log.ts` (server): the history

```ts
const list = await listAuditLog({
  actionPrefix: 'reservation.', // start of the action name; from HISTORY_GROUPS
  entityType: 'reservation', // kind of record, exactly as stored
  entityId: reservation.id, // with entityType: one record
  actorAdminId: admin.id, // only what this dashboard user did
  from: '2026-11-01', // first day, at the property
  to: '2026-11-30', // last day, whole day included
  ...parsePagination(params),
});
// Page<AuditLogEntry>: { items, total, page, pageSize, pageCount }, newest first.
// An entry: { id, at, actorAdminId, actorLabel, action, entityType, entityId, summary, before, after }

const trail = await listRecordHistory('guest', guest.id); // AuditTrailEntry[] for <AuditTrail>
```

A filter value that is not well formed is ignored; a malformed `actorAdminId` matches nothing.
The stored address hash is never selected. One query per page. `summary` is a plain sentence
written by whoever made the change; show it as it is. `before` and `after` hold the changed
fields with the booking core's camelCase names: put them through the tables of 6.6 before
showing them.

### 6.8 The rest

| Module                    | Exports                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `errors.ts` (pure)        | `describeBookingError(error)` gives `{ message, details, fieldErrors, code }`; `describeHolder(holder)` gives one line for what holds a villa; `inDashboardWords(text)` |
| `flash.ts` (server)       | `setFlash(message, tone?)` in an action before `redirect()` (the wrapper's `savedAndGo` does it); `readFlash()`; `clearFlash()`                                         |
| `flash-token.ts` (server) | The signed token inside the cookie: `createFlashToken`, `verifyFlashToken`, `cleanFlashMessage`                                                                         |
| `today.ts` (server)       | `getTodayView()` (everything on Today); `listWaitingEnquiries(limit)` (new enquiries, oldest first); `recordsEverKept()`                                                |
| `nav.ts` (pure)           | `ADMIN_NAV`, `QUICK_NAV_KEYS`, `navFor(role)`, `quickNavFor(role)`, `allNavItems()`, `currentState(pathname, href)`, `sectionLabel(pathname)`                           |
| `session-actions.ts`      | The frame's own actions: `signOut`, `signOutEverywhere` (every device, this one too), `signOutOtherDevices` (keeps this one)                                            |

## 7. `src/components/admin`

Import each from its own file: `@/components/admin/page-header`. Server components unless marked
_client_. Use the design system (`@/components/ui`) directly for everything not listed: `Button`,
`ButtonLink`, `SubmitButton`, `Badge`, `Notice`, `EmptyState`, `Field`, `Input`, `Select`, `Card`.

### 7.1 Page structure

| Component        | Props                                                                                                           | Notes                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `PageHeader`     | `title`, `description?`, `eyebrow?`, `back? { href, label }`, `status?`, `actions?`, `flash? = true`            | The `h1`, and the message left by a redirecting action. One per page, first. `actions`: one primary button, others `secondary` or `quiet` |
| `SectionCard`    | `title`, `description?`, `action?`, `aside?`, `headingLevel? = 2`, `padding? 'normal' \| 'flush'`, `className?` | A headed panel; a labelled region. `action`: a link such as "All bookings"; `aside`: a count or a badge beside the heading                |
| `DefinitionList` | `items: { label, value, note? }[]`, `layout? 'rows' \| 'columns'`                                               | A record's details. An empty `value` shows "Not recorded"                                                                                 |
| `FlashMessage`   | `className?`                                                                                                    | Only for a page without a `PageHeader`                                                                                                    |

### 7.2 Forms (all _client_; server pages render them directly)

| Component            | Props                                                                                                                                  | Notes                                                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ActionForm`         | `action`, `hiddenFields? Record<string,string>`, `summary? = true`, any `<form>` attribute                                             | Posts to an `adminAction`. Shows the result at the top (announced; focused after a refusal), keeps typed values, `noValidate` (the server's wording is the only wording) |
| `FormActions`        | `<div>` attributes                                                                                                                     | The row of buttons: the main one first (`SubmitButton`), then a `quiet` cancel link                                                                                      |
| `TextField`          | `name`, `label`, `hint?`, `required?`, `optional?`, `defaultValue?`, any `<input>` attribute (`type`, `autoComplete`, `inputMode`)     | One line: names, phones, emails, amounts                                                                                                                                 |
| `TextAreaField`      | as `TextField`, with `<textarea>` attributes (`rows`)                                                                                  |                                                                                                                                                                          |
| `SelectField`        | as `TextField`, with `<option>` children                                                                                               |                                                                                                                                                                          |
| `DateInputField`     | `name`, `label`, `hint?`, `defaultValue?`, `min?`, `max?` (all `'YYYY-MM-DD'`)                                                         | The browser's date picker                                                                                                                                                |
| `NumberField`        | `name`, `label`, `itemLabel`, `defaultValue?`, `min?`, `max?`                                                                          | Minus and plus buttons; `itemLabel` names them ("One more: adults")                                                                                                      |
| `CheckboxField`      | `name`, `label`, `hint?`, `defaultChecked?`, `value?`                                                                                  | One yes or no                                                                                                                                                            |
| `CheckboxGroupField` | `name`, `legend`, `hint?`, `options: { value, label, hint?, disabled? }[]`, `defaultValues?`                                           | Several boxes under one question (villas); read with `formUnitIds()`                                                                                                     |
| `ConfirmSubmit`      | `children` (the button's label), `title`, `description`, `confirmLabel`, `cancelLabel? = 'No, go back'`, `variant?`, `size?`, `plain?` | The only submit button of a form whose action has `{ confirm: true }`. Dialog with JavaScript, a second step without. `title` asks, `description` says what will happen  |
| `useActionForm()`    |                                                                                                                                        | `{ state, pending, fieldId, registerField }` for your own client component inside an `ActionForm`                                                                        |

Every field shows the action's message for its `name`, tied to the control with
`aria-describedby` and `aria-invalid`, and the value that was typed when the form comes back.

### 7.3 Lists

| Component    | Props                                                                                                                                                       | Notes                                                                                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FilterBar`  | `action` (the list's path), `label`, `activeCount?`, `keep? Record<string,string>`, `submitLabel?`, children (the fields)                                   | A GET form. Fields are the design system's `Field` + `Input`/`Select`/`DateField` with `name` and `defaultValue` from the address                                                                  |
| `FilterTabs` | `label`, `tabs: { key, label, href, count?, current }[]`                                                                                                    | One-tap filter links with counts; the one that is on carries `aria-current`                                                                                                                        |
| `ListTable`  | `caption`, `columns`, `rowKey`, `list` (a `Page<Row>`) or `rows`, `hrefFor?`, `empty`, `narrow? 'cards' \| 'scroll'`, `captionHidden? = true`, `hideCount?` | Count line, the design system's `Table`, `Pagination`. `cards` (default): each row a card below 768 px. `scroll`: keeps columns, scrolls sideways with a visible cue and a named, focusable region |
| `RowLink`    | `href`, `children`                                                                                                                                          | The link that opens a record from a row: 44 px tall                                                                                                                                                |
| `AuditTrail` | `entries: AuditTrailEntry[]`, `initial? = 6`, `now?`, `emptyText?`                                                                                          | What happened to a record, newest first; older entries fold away (no JavaScript needed)                                                                                                            |

### 7.4 Values

| Component                                                                                                                                        | Props                                                            | Shows                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EnquiryStatusBadge`, `BookingStatusBadge`, `PaymentStatusBadge`, `NoticeStatusBadge`, `VillaStatusBadge`, `RateStatusBadge`, `ChannelLinkBadge` | `status`, `className?`                                           | The fixed words with an icon and a tone; the meaning as a tooltip. `RateStatusBadge` takes `draft` or `current` (`isPublished ? 'current' : 'draft'`) |
| `StayDates`                                                                                                                                      | `checkIn`, `checkOut`, `today?`, `layout? 'inline' \| 'stacked'` | "Fri 12 Feb to Sun 14 Feb 2027, 2 nights"; with `today`, also "(arrives in 3 days)"                                                                   |
| `GuestContact`                                                                                                                                   | `phone?`, `email?`, `layout? 'stacked' \| 'inline'`              | `tel:` and `mailto:` links, 44 px tall; plain text when a number cannot be dialled                                                                    |
| `Money`                                                                                                                                          | `amountMinor`, `currency?`, `empty? = 'Not recorded'`            | "Rs 1,20,000", tabular figures                                                                                                                        |
| `RelativeTime`                                                                                                                                   | `at: Date`, `now?`, `mode? 'ago' \| 'waiting'`                   | "3 hours ago" in a `<time>`; the exact moment in the tooltip. Pass one `now` per page                                                                 |
| `OccupancyStrip`                                                                                                                                 | `nights: NightAvailability[]`, `today`, `label?`                 | Villas taken out of those in service, per night, in figures and words                                                                                 |

### 7.5 The frame's own pieces

`AdminFrame`, `AdminNav`, `QuickBar`, `AdminMenu`, `PersonBlock`, `RefreshOnReturn`,
`FlashAnnouncer`: used by the layout and by each other. You do not need them in a section.

## 8. Words on screen

| Say                                   | Not                                               |
| ------------------------------------- | ------------------------------------------------- |
| Booking                               | reservation, record                               |
| Villa                                 | unit, room, inventory                             |
| Enquiry                               | lead, request                                     |
| Guest                                 | customer, user                                    |
| Blocked dates                         | block, allocation, hold                           |
| Notice                                | notification, outbox item                         |
| History                               | audit log                                         |
| "Booked through" + the channel's name | source channel, `channel_code`                    |
| "Arriving", "Leaving", "2 nights"     | check-in date, check-out date                     |
| "Rs 12,000" (`Money`)                 | 1200000, 12000.00                                 |
| The label from `labels.ts`            | `checked_in`, `no_show`, `skipped_not_configured` |

- Headings in sentence case. No exclamation marks. Indian English.
- An error says what happened, that nothing was saved (or what was), and what to do next.
- A button says what it does: "Cancel booking", not "Submit"; a confirmation repeats it: "Yes,
  cancel the booking".
- An empty list says why it is empty and what to do: never just "No data".
- A date is written with its weekday; a stay always with its number of nights.

## 9. Phones and accessibility

- Check every screen at 390 px. One column below `sm`; `SectionCard`s stack; `xl:grid-cols-2`
  and wider layouts only from 1280 px (the rail takes 272 px of a 1024 px window).
- Every target a thumb might want is 44 px tall: `RowLink`, `GuestContact`, buttons, the links
  in `PageHeader`. For another link in a list: `className="link inline-flex min-h-11 items-center"`.
- The bottom bar covers the last 80 px of the window: the frame already pads `main` for it. Do
  not use `position: fixed` at the bottom of a page.
- Tables: `ListTable` with `narrow="cards"` unless the columns must stay side by side (the
  calendar), then `narrow="scroll"`, or your own scroll region with `role="region"`,
  `tabIndex={0}`, an accessible name and a visible cue.
- Status is never colour alone: use the badges. Counts and marks have words for screen readers
  (see `OccupancyStrip`).
- One `h1` (`PageHeader`), `h2` for each `SectionCard`. Give lists that are not tables an
  `aria-label`.
- Do not restyle focus. Do not remove `aria-describedby` wiring by spreading your own.
- Semantic colour utilities only (`text-ink-muted`, `border-line`, `bg-raised`): the default
  Tailwind palette does not exist. Text is never below 12 px, and 12 px only in spaced capitals.
- A bare `<a>` or `<Link>` is styled as a text link. Give a link that is a card, a tab or a
  button a class.

## 10. Things that will bite

- **Type page props with `ListPageProps` and `RecordPageProps`**, or spell them out
  (`{ params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }`), not with
  `PageProps<'/admin/...'>`. While several build folders exist side by side (`.next-admin`,
  `.next-pages`, ...) TypeScript picks one generated route list, and it may not know your new
  route: `tsc` then fails with "does not satisfy the constraint 'AppRoutes'".
- **`'use server'` files export only async functions.** `export const x = adminAction(...)` is
  fine (it returns one). Constants, schemas and types stay unexported or move to another file.
- **A `<select>` forgets a refused choice** when React resets the form after an action.
  `SelectField` handles it with a key; if you write a raw `Select` inside an `ActionForm`, give it
  `key={value}` too.
- **Passwords and anything named like one are never echoed back**; their fields come back empty.
- **`redirect()` and `notFound()` throw.** Outside the wrapper, never catch them; inside a
  `catch`, call `unstable_rethrow(error)` first.
- **Do not read `searchParams` or the path in a layout**: layouts do not re-render on navigation.
- **Dates:** `todayInTimeZone()` for today; `addDays`, `nightsBetween`, `formatDate` from
  `src/lib/dates.ts`. Never `new Date('2027-02-14')` for a stay date.
- **The count in the frame** is as fresh as the last full load, action or return to the tab. Do
  not build a second counter into a page header; link to the list.
- **Prefetching:** every page is dynamic, so a link fetches nothing ahead of the click (the
  browser sends a tiny request per visible link in a production build; that is normal).
- **A fault in an action is reported on the form**, not on the error screen, and logged on the
  server as `[dashboard] An action failed. Reference XXXXXX.` with the error. Look there first
  when someone quotes a reference.
- **In `next dev`** every Server Action call is printed in the terminal with its arguments; form
  fields are not (a `FormData` prints as `{}`).

## 11. Tests

| What                                                                       | Where                                  | Run                                                 |
| -------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------- |
| Wrapper, fields, list parameters, formats, labels, navigation, flash token | `tests/unit/admin`                     | `npx vitest run --project unit tests/unit/admin`    |
| `listAuditLog`, `listRecordHistory`, the reads behind Today                | `tests/db/admin/shell-queries.test.ts` | `npx vitest run --project db tests/db/admin`        |
| Sign-in, navigation, Today, account, sign-out, password change             | `tests/e2e/admin-shell.spec.ts`        | `npx playwright test tests/e2e/admin-shell.spec.ts` |

In PowerShell, set an environment variable on its own line before the command:

```powershell
# Database tests on their own port and folder
$env:TEST_DB_PORT = "54354"; $env:TEST_DB_DIR = ".local/test-pgdata-admin"
npx vitest run --project db tests/db/admin

# Browser tests against a server that is already running (npm run dev, or next start)
$env:E2E_BASE_URL = "http://localhost:3000"
npx playwright test tests/e2e/admin-shell.spec.ts --project=desktop
```

Without `E2E_BASE_URL`, `npx playwright test` builds the site and starts it with a throw-away
database by itself (`npm run e2e:server`).

**Signing in from a spec** (`tests/e2e/support/admin.ts`):

```ts
import { signIn } from './support/admin';

test('the list of enquiries opens', async ({ page }) => {
  await signIn(page); // through the real form; ends on /admin
  await page.goto('/admin/enquiries');
  // ...
});
```

| Export                                                    | What it does                                                                                                                                       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adminLogin()`                                            | `{ email, password }` from the file named by `E2E_ADMIN_FILE`, else `.local/dev-admin.txt` when `E2E_BASE_URL` is set, else `.local/e2e-admin.txt` |
| `signIn(page, next?, login?)`                             | Signs in through the form. With `next`, starts from `/admin/login?next=...` and ends on that page                                                  |
| `submitSignIn(page, login)`                               | Fills in and presses "Sign in" without waiting (for testing refusals)                                                                              |
| `signOut(page)`                                           | Presses the frame's "Sign out" (rail or menu) and waits for the sign-in page                                                                       |
| `LOGIN_PATH`, `DASHBOARD_PATH`, `GENERIC_SIGN_IN_FAILURE` | Constants                                                                                                                                          |

Conventions for dashboard specs:

- Put `@desktop-only` in the title of a test that changes data: the phone project skips it. Add a
  few read-only checks that run at phone size too.
- Create what a test needs, with unique names and far-future dates; do not depend on a
  particular demo row staying as it is. Leave the sign-in as you found it.
- Call `expectAccessible(page)` and `expectNoSidewaysScroll(page)` (`tests/e2e/support/checks.ts`)
  on every screen, and `watchPage(page)` before the first `goto` to catch blocked requests and
  console errors.
- Keep wrong-password attempts to a minimum: five failures for one email, or twenty from one
  address, within 15 minutes pause signing in for everyone using that server. A successful
  sign-in clears the per-email count, not the per-address one.
- A page that is drawn while a dialog is open in another window can take long on a machine
  without a graphics card (the test browsers draw in software). To check what a second signed-in
  device gets, ask with `context.request.get(path, { maxRedirects: 0 })` instead of opening the
  page, as the "Sign out everywhere" test does.
