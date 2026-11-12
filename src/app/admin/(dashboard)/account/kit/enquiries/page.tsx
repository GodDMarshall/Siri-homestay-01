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

const PATH = '/admin/account/kit/enquiries';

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
