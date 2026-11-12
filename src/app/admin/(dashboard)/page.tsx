import {
  BedDouble,
  CalendarPlus,
  CircleCheck,
  Clock,
  Inbox,
  LogIn,
  LogOut,
  MailWarning,
  Phone,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { OccupancyStrip } from '@/components/admin/occupancy-strip';
import { PageHeader } from '@/components/admin/page-header';
import { RelativeTime } from '@/components/admin/relative-time';
import { RowLink } from '@/components/admin/row-link';
import { SectionCard } from '@/components/admin/section-card';
import { BookingStatusBadge } from '@/components/admin/status-badge';
import { StayDates } from '@/components/admin/stay-dates';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import {
  formatGuestCount,
  formatVillaCount,
  formatVillaNames,
  formatWaiting,
  telHref,
} from '@/lib/admin/format';
import { NOTICE_KIND_LABELS } from '@/lib/admin/labels';
import { hrefWithQuery } from '@/lib/admin/list-params';
import { getTodayView, type TodayView, type WaitingEnquiry } from '@/lib/admin/today';
import { requireAdmin } from '@/lib/auth/guards';
import type { ReservationListItem } from '@/lib/booking/types';
import { formatDate, formatDateTime, type CalendarDate } from '@/lib/dates';
import type { OutboxMessage } from '@/lib/notify/outbox';

export const metadata: Metadata = { title: 'Today' };

const ENQUIRIES = '/admin/enquiries';
const BOOKINGS = '/admin/reservations';
const CALENDAR = '/admin/calendar';
const NOTICES = '/admin/notifications';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const sectionLink = 'link inline-flex min-h-11 items-center text-sm font-semibold';

/** "Good morning" by the clock at the property, whatever the server's own time zone. */
function greeting(now: Date): string {
  const text = formatDateTime(now);
  const hour = Number(text.slice(text.lastIndexOf(',') + 2, text.lastIndexOf(':')));
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

function tonightSentence(view: TodayView): string {
  const tonight = view.summary.occupancy[0];
  if (!tonight) return '';
  if (tonight.sellableUnits === 0) return 'No villa is in service tonight.';
  const taken = Math.max(0, tonight.sellableUnits - tonight.freeUnits);
  if (taken === 0)
    return `None of the ${formatVillaCount(tonight.sellableUnits)} is taken tonight.`;
  if (tonight.freeUnits === 0) {
    return `All ${formatVillaCount(tonight.sellableUnits)} are taken tonight.`;
  }
  return `${taken} of the ${formatVillaCount(tonight.sellableUnits)} ${taken === 1 ? 'is' : 'are'} taken tonight.`;
}

// ---------------------------------------------------------------------------
// The four figures at the top
// ---------------------------------------------------------------------------

function Figure({
  href,
  icon,
  figure,
  label,
  note,
}: {
  href: string;
  icon: ReactNode;
  figure: number;
  label: string;
  note: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex h-full min-h-28 flex-col gap-1 rounded-lg border border-line bg-raised p-4 shadow-sm transition-colors duration-quick hover:border-line-strong sm:p-5"
      >
        <span className="flex items-center justify-between gap-2 text-ink-muted">
          <span className="text-sm font-semibold text-ink">{label}</span>
          <span className="text-tile [&>svg]:size-5" aria-hidden="true">
            {icon}
          </span>
        </span>
        <span className="font-display text-4xl text-ink tabular-nums">{figure}</span>
        <span className="text-xs text-ink-muted">{note}</span>
      </Link>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

function Quiet({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm text-ink-muted">
      <CircleCheck className="size-4 flex-none text-success" aria-hidden="true" />
      {children}
    </p>
  );
}

function WaitingRow({ enquiry, now }: { enquiry: WaitingEnquiry; now: Date }) {
  const long = now.getTime() - enquiry.receivedAt.getTime() >= ONE_DAY_MS;
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <RowLink href={`${ENQUIRIES}/${enquiry.id}`}>{enquiry.guestName}</RowLink>
        <p className="text-sm text-ink-muted">
          <StayDates checkIn={enquiry.checkIn} checkOut={enquiry.checkOut} />
          {' · '}
          {formatGuestCount(enquiry.adults, enquiry.children)}
          {' · '}
          {formatVillaCount(enquiry.unitsRequested)}
        </p>
      </div>
      <Badge tone={long ? 'warning' : 'neutral'} className="flex-none self-start sm:self-center">
        <Clock aria-hidden="true" />
        <span>
          Waiting{' '}
          <time
            dateTime={enquiry.receivedAt.toISOString()}
            title={formatDateTime(enquiry.receivedAt)}
          >
            {formatWaiting(enquiry.receivedAt, now)}
          </time>
        </span>
      </Badge>
    </li>
  );
}

function StayRow({
  stay,
  today,
  showDates,
}: {
  stay: ReservationListItem;
  today: CalendarDate;
  /** Arrivals and departures are today by definition; the other lists say when. */
  showDates: boolean;
}) {
  const tel = telHref(stay.guest.phone);
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <RowLink href={`${BOOKINGS}/${stay.id}`}>{stay.guest.fullName}</RowLink>
        <p className="text-sm text-ink-muted">
          {formatVillaNames(stay.units)}
          {' · '}
          {formatGuestCount(stay.adults, stay.children)}
          {showDates ? (
            <>
              {' · '}
              <StayDates checkIn={stay.checkIn} checkOut={stay.checkOut} today={today} />
            </>
          ) : null}
        </p>
      </div>
      <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1">
        <BookingStatusBadge status={stay.status} />
        {tel && stay.guest.phone ? (
          <a
            href={tel}
            className="link inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold whitespace-nowrap"
          >
            <Phone className="size-4" aria-hidden="true" />
            <span>
              <span className="sr-only">Call {stay.guest.fullName}, </span>
              {stay.guest.phone}
            </span>
          </a>
        ) : null}
      </div>
    </li>
  );
}

function StayList({
  stays,
  today,
  showDates = false,
  label,
}: {
  stays: readonly ReservationListItem[];
  today: CalendarDate;
  showDates?: boolean;
  label: string;
}) {
  return (
    <ul aria-label={label}>
      {stays.map((stay) => (
        <StayRow key={stay.id} stay={stay} today={today} showDates={showDates} />
      ))}
    </ul>
  );
}

function noticeRecordHref(notice: OutboxMessage): string | null {
  if (!notice.relatedId) return null;
  if (notice.relatedType === 'enquiry') return `${ENQUIRIES}/${notice.relatedId}`;
  if (notice.relatedType === 'reservation') return `${BOOKINGS}/${notice.relatedId}`;
  return null;
}

function UnsentNotices({ view }: { view: TodayView }) {
  const { failed, notSetUp, latestFailed, emailConfigured } = view.notices;
  if (failed === 0 && notSetUp === 0) return null;
  return (
    <SectionCard
      title="Notices that were not sent"
      aside={
        <Badge tone={failed > 0 ? 'error' : 'neutral'}>
          <MailWarning aria-hidden="true" />
          {failed + notSetUp}
        </Badge>
      }
      action={
        <Link href={NOTICES} className={sectionLink}>
          All notices
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        {failed > 0 ? (
          <div>
            <p className="text-sm text-ink">
              {failed === 1 ? '1 email' : `${failed} emails`} could not be delivered. Open Notices
              to see why and to try again, or contact the guest another way.
            </p>
            <ul className="mt-2" aria-label="Latest notices that failed">
              {latestFailed.map((notice) => {
                const record = noticeRecordHref(notice);
                return (
                  <li
                    key={notice.id}
                    className="flex flex-col border-t border-line py-2 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <span className="min-w-0 text-sm">
                      {record ? (
                        <RowLink href={record}>{NOTICE_KIND_LABELS[notice.kind]}</RowLink>
                      ) : (
                        <span className="font-semibold text-ink">
                          {NOTICE_KIND_LABELS[notice.kind]}
                        </span>
                      )}
                      {notice.recipient ? (
                        <span className="block text-ink-muted [overflow-wrap:anywhere]">
                          To {notice.recipient}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex-none text-xs text-ink-muted">
                      <RelativeTime at={notice.createdAt} now={view.readAt} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        {notSetUp > 0 ? (
          <p className="text-sm text-ink">
            {notSetUp === 1 ? '1 notice was' : `${notSetUp} notices were`} recorded but not sent,
            because{' '}
            {emailConfigured
              ? 'email was not set up at the time, or there was no address to send to.'
              : 'the website has no email service set up yet. Until it has, nobody is emailed when an enquiry arrives: check this screen for new enquiries.'}
          </p>
        ) : null}
      </div>
    </SectionCard>
  );
}

function FirstSteps({ isOwner }: { isOwner: boolean }) {
  const steps: Array<{ href: string; label: string; why: string }> = [
    {
      href: '/admin/account',
      label: 'Choose your own password',
      why: 'The one you were given was only for getting in.',
    },
    {
      href: '/admin/villas',
      label: 'Check the villas',
      why: 'See that all five are listed and in service.',
    },
    {
      href: '/admin/reservations/new',
      label: 'Enter the bookings you already have',
      why: 'Until you do, every night looks free. The calendar is only as true as what is entered here.',
    },
    isOwner
      ? {
          href: '/admin/settings',
          label: 'Say where new enquiries should be emailed',
          why: 'Also the check-in and check-out times, once you have decided them.',
        }
      : {
          href: '/admin/confirm',
          label: 'Look at what is still to confirm',
          why: 'A list of facts about the homestay that the owner has not confirmed yet.',
        },
  ];
  return (
    <SectionCard
      title="Welcome. Four things to do first"
      description="Nothing has been entered yet. These steps make the dashboard yours."
    >
      <ol className="grid gap-x-8 gap-y-1 md:grid-cols-2">
        {steps.map((step, index) => (
          <li key={step.href} className="flex gap-3 py-2">
            <span
              className="flex size-8 flex-none items-center justify-center rounded-full border border-line-strong font-display text-base tabular-nums"
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <span className="min-w-0">
              <RowLink href={step.href}>{step.label}</RowLink>
              <span className="block text-sm text-ink-muted">{step.why}</span>
            </span>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export default async function TodayPage() {
  const admin = await requireAdmin('/admin');
  const view = await getTodayView();
  const { summary, waiting, inHouse, readAt } = view;
  const { today } = summary;

  const oldest = waiting[0];
  const firstNight = summary.occupancy[0]?.date;
  const lastNight = summary.occupancy[summary.occupancy.length - 1]?.date;

  return (
    <>
      <PageHeader
        eyebrow={formatDate(today, 'long')}
        title="Today"
        description={`${greeting(readAt)}, ${firstName(admin.displayName)}. ${tonightSentence(view)}`}
        actions={
          <ButtonLink href={`${BOOKINGS}/new`}>
            <CalendarPlus aria-hidden="true" />
            New booking
          </ButtonLink>
        }
      />

      <div className="flex flex-col gap-6">
        <ul
          className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
          aria-label="Today in figures"
        >
          <Figure
            href={hrefWithQuery(ENQUIRIES, { status: 'new' })}
            icon={<Inbox />}
            figure={summary.newEnquiries}
            label="New enquiries"
            note={
              oldest
                ? `The oldest has waited ${formatWaiting(oldest.receivedAt, readAt)}`
                : 'None waiting'
            }
          />
          <Figure
            href="#arriving"
            icon={<LogIn />}
            figure={summary.arrivals.length}
            label="Arriving today"
            note={summary.arrivals.length === 0 ? 'Nobody due' : 'See who, below'}
          />
          <Figure
            href="#leaving"
            icon={<LogOut />}
            figure={summary.departures.length}
            label="Leaving today"
            note={summary.departures.length === 0 ? 'Nobody due' : 'See who, below'}
          />
          <Figure
            href="#in-house"
            icon={<BedDouble />}
            figure={summary.inHouse.units}
            label={summary.inHouse.units === 1 ? 'Villa in use' : 'Villas in use'}
            note={
              summary.inHouse.guests === 0
                ? 'No guests checked in'
                : `${summary.inHouse.guests} ${summary.inHouse.guests === 1 ? 'guest' : 'guests'} checked in`
            }
          />
        </ul>

        {view.firstRun ? <FirstSteps isOwner={admin.role === 'owner'} /> : null}

        <SectionCard
          title="Waiting for an answer"
          description="New enquiries from the website, the one that has waited longest first."
          aside={
            summary.newEnquiries > 0 ? <Badge tone="warning">{summary.newEnquiries}</Badge> : null
          }
          action={
            <Link href={ENQUIRIES} className={sectionLink}>
              All enquiries
            </Link>
          }
        >
          {waiting.length === 0 ? (
            <Quiet>No enquiry is waiting for an answer.</Quiet>
          ) : (
            <>
              <ul aria-label="Enquiries waiting for an answer">
                {waiting.map((enquiry) => (
                  <WaitingRow key={enquiry.id} enquiry={enquiry} now={readAt} />
                ))}
              </ul>
              {summary.newEnquiries > waiting.length ? (
                <p className="mt-3 text-sm text-ink-muted">
                  And {summary.newEnquiries - waiting.length} more.{' '}
                  <Link href={hrefWithQuery(ENQUIRIES, { status: 'new' })}>
                    See all new enquiries
                  </Link>
                </p>
              ) : null}
            </>
          )}
        </SectionCard>

        <div className="grid gap-6 xl:grid-cols-2">
          <div id="arriving" className="scroll-mt-24">
            <SectionCard title="Arriving today" className="h-full">
              {summary.arrivals.length === 0 ? (
                <Quiet>Nobody arrives today.</Quiet>
              ) : (
                <StayList stays={summary.arrivals} today={today} label="Guests arriving today" />
              )}
            </SectionCard>
          </div>
          <div id="leaving" className="scroll-mt-24">
            <SectionCard title="Leaving today" className="h-full">
              {summary.departures.length === 0 ? (
                <Quiet>Nobody leaves today.</Quiet>
              ) : (
                <StayList stays={summary.departures} today={today} label="Guests leaving today" />
              )}
            </SectionCard>
          </div>
        </div>

        <div id="in-house" className="scroll-mt-24">
          <SectionCard
            title="In house"
            description="Guests recorded as checked in. Mark each arrival as checked in to keep this true."
          >
            {inHouse.length === 0 ? (
              <Quiet>No guests are checked in.</Quiet>
            ) : (
              <>
                <StayList stays={inHouse} today={today} showDates label="Guests in house" />
                {summary.inHouse.reservations > inHouse.length ? (
                  <p className="mt-3 text-sm text-ink-muted">
                    And {summary.inHouse.reservations - inHouse.length} more.{' '}
                    <Link href={hrefWithQuery(BOOKINGS, { status: 'checked_in' })}>
                      See everyone in house
                    </Link>
                  </p>
                ) : null}
              </>
            )}
          </SectionCard>
        </div>

        <SectionCard
          title="Next 14 nights"
          description={
            firstNight && lastNight
              ? `Villas taken each night, out of those in service: ${formatDate(firstNight, 'weekday-short')} to ${formatDate(lastNight, 'weekday')}. Bookings, tentative ones and blocked dates all count.`
              : undefined
          }
          action={
            <Link href={CALENDAR} className={sectionLink}>
              Open the calendar
            </Link>
          }
        >
          <OccupancyStrip nights={summary.occupancy} today={today} />
        </SectionCard>

        <SectionCard
          title="Coming up"
          description="The next bookings to arrive."
          action={
            <Link href={BOOKINGS} className={sectionLink}>
              All bookings
            </Link>
          }
        >
          {summary.upcoming.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No bookings are coming up. When a guest books by phone or WhatsApp, enter it with
              &ldquo;New booking&rdquo; so the calendar stays true.
            </p>
          ) : (
            <StayList stays={summary.upcoming} today={today} showDates label="Upcoming bookings" />
          )}
          {summary.tentativeReservations > 0 ? (
            <p className="mt-4 border-t border-line pt-3 text-sm text-ink-muted">
              {summary.tentativeReservations === 1
                ? '1 booking is'
                : `${summary.tentativeReservations} bookings are`}{' '}
              still tentative: held, but not yet confirmed with the guest.{' '}
              <Link href={hrefWithQuery(BOOKINGS, { status: 'tentative' })}>
                See tentative bookings
              </Link>
            </p>
          ) : null}
        </SectionCard>

        <UnsentNotices view={view} />
      </div>
    </>
  );
}
