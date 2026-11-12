import { ActionForm, FormActions } from '@/components/admin/action-form';
import { AuditTrail } from '@/components/admin/audit-trail';
import { ConfirmSubmit } from '@/components/admin/confirm-submit';
import { DefinitionList } from '@/components/admin/definition-list';
import { FilterBar, FilterTabs } from '@/components/admin/filter-bar';
import {
  CheckboxField,
  CheckboxGroupField,
  DateInputField,
  NumberField,
  SelectField,
  TextAreaField,
  TextField,
} from '@/components/admin/form-fields';
import { GuestContact } from '@/components/admin/guest-contact';
import { ListTable } from '@/components/admin/list-table';
import { Money } from '@/components/admin/money';
import { PageHeader } from '@/components/admin/page-header';
import { RelativeTime } from '@/components/admin/relative-time';
import { SectionCard } from '@/components/admin/section-card';
import {
  BookingStatusBadge,
  ChannelLinkBadge,
  EnquiryStatusBadge,
  NoticeStatusBadge,
  PaymentStatusBadge,
  RateStatusBadge,
  VillaStatusBadge,
} from '@/components/admin/status-badge';
import { StayDates } from '@/components/admin/stay-dates';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { DateField, Input, Select } from '@/components/ui/input';
import { SubmitButton } from '@/components/ui/submit-button';
import { listAuditLog, type AuditLogEntry } from '@/lib/admin/audit-log';
import { HISTORY_GROUPS, actionLabel, recordKindLabel } from '@/lib/admin/labels';
import {
  countActiveFilters,
  dateFilter,
  hrefWithQuery,
  pageHrefBuilder,
  parsePagination,
  textFilter,
  type SearchParams,
} from '@/lib/admin/list-params';
import { requireAdmin } from '@/lib/auth/guards';
import { listUnits } from '@/lib/booking';
import { ENQUIRY_STATUSES, PAYMENT_STATUSES, RESERVATION_STATUSES } from '@/lib/booking/types';
import { addDays, todayInTimeZone } from '@/lib/dates';
import type { TableColumn } from '@/components/ui/table';
import { kitAction, kitOwnerAction } from './actions';

const PATH = '/admin/account/kit';

const columns: ReadonlyArray<TableColumn<AuditLogEntry>> = [
  { key: 'what', header: 'What happened', rowHeader: true, cell: (row) => actionLabel(row.action) },
  { key: 'record', header: 'Record', cell: (row) => recordKindLabel(row.entityType) },
  { key: 'summary', header: 'Details', cell: (row) => row.summary },
  { key: 'who', header: 'Who', cell: (row) => row.actorLabel },
  { key: 'when', header: 'When', cell: (row) => <RelativeTime at={row.at} /> },
];

export default async function KitPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin(PATH);
  const params = await searchParams;
  const group = HISTORY_GROUPS.find((item) => item.prefix === textFilter(params, 'about'))?.prefix;
  const from = dateFilter(params, 'from');
  const to = dateFilter(params, 'to');
  const filters = { about: group, from, to };
  const { page, pageSize } = parsePagination(params, { defaultSize: 5 });
  const [list, units] = await Promise.all([
    listAuditLog({ actionPrefix: group, from, to, page, pageSize }),
    listUnits(),
  ]);
  const today = todayInTimeZone();

  return (
    <>
      <PageHeader
        back={{ href: '/admin/account', label: 'My account' }}
        eyebrow="Booking"
        title="Kit check"
        status={<BookingStatusBadge status="confirmed" />}
        description="Every shared piece, to look at."
        actions={<ButtonLink href="/admin">Main action</ButtonLink>}
      />
      <div className="flex flex-col gap-6">
        <SectionCard title="Badges">
          <div className="flex flex-wrap gap-2">
            {ENQUIRY_STATUSES.map((status) => (
              <EnquiryStatusBadge key={status} status={status} />
            ))}
            {RESERVATION_STATUSES.map((status) => (
              <BookingStatusBadge key={status} status={status} />
            ))}
            {PAYMENT_STATUSES.map((status) => (
              <PaymentStatusBadge key={status} status={status} />
            ))}
            <NoticeStatusBadge status="pending" />
            <NoticeStatusBadge status="sent" />
            <NoticeStatusBadge status="failed" />
            <NoticeStatusBadge status="skipped_not_configured" />
            <VillaStatusBadge status="active" />
            <VillaStatusBadge status="out_of_service" />
            <RateStatusBadge status="draft" />
            <RateStatusBadge status="current" />
            <ChannelLinkBadge status="not_connected" />
            <ChannelLinkBadge status="not_applicable" />
          </div>
        </SectionCard>

        <SectionCard title="Record details">
          <DefinitionList
            items={[
              {
                label: 'Stay',
                value: (
                  <StayDates
                    checkIn={addDays(today, 3)}
                    checkOut={addDays(today, 5)}
                    today={today}
                  />
                ),
              },
              {
                label: 'Guest',
                value: <GuestContact phone="98765 43210" email="test.guest.one@example.com" />,
              },
              {
                label: 'Quoted',
                value: <Money amountMinor={12345678} />,
                note: 'A note you keep.',
              },
              { label: 'Paid', value: <PaymentStatusBadge status="pending" /> },
              { label: 'Notes', value: null },
            ]}
          />
        </SectionCard>

        <SectionCard title="A form">
          <ActionForm action={kitAction}>
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField name="guest.fullName" label="Guest name" required autoComplete="off" />
              <SelectField name="outcome" label="What should happen" defaultValue="stay">
                <option value="stay">Save and stay</option>
                <option value="go">Save and go</option>
                <option value="refuse">Refuse</option>
                <option value="block">Block the dates</option>
                <option value="missing">Record missing</option>
                <option value="transition">Bad status move</option>
                <option value="fault">Fault</option>
                <option value="enquire">Create an enquiry</option>
                <option value="answer">Answer the newest enquiry</option>
              </SelectField>
              <DateInputField name="startsOn" label="First night" defaultValue={today} />
              <DateInputField name="endsOn" label="Ends on" defaultValue={addDays(today, 2)} />
              <NumberField
                name="adults"
                label="Adults"
                itemLabel="adults"
                defaultValue={2}
                min={0}
                max={40}
              />
              <TextField name="amount" label="Amount in rupees" optional inputMode="decimal" />
            </div>
            <CheckboxGroupField
              name="unitIds"
              legend="Which villas?"
              hint="Tick one or more."
              options={units.map((unit) => ({ value: unit.id, label: unit.name }))}
            />
            <TextAreaField name="notes" label="Notes" optional rows={3} />
            <CheckboxField name="agree" label="Tick me" />
            <FormActions>
              <SubmitButton>Save</SubmitButton>
              <ButtonLink href="/admin/account" variant="quiet">
                Cancel
              </ButtonLink>
            </FormActions>
          </ActionForm>
          <div className="mt-6">
            <ActionForm action={kitOwnerAction}>
              <FormActions>
                <ConfirmSubmit
                  title="Do the owner thing?"
                  description="It cannot be undone."
                  confirmLabel="Yes, do it"
                >
                  Owner thing
                </ConfirmSubmit>
              </FormActions>
            </ActionForm>
          </div>
        </SectionCard>

        <SectionCard title="A list" padding="normal">
          <div className="flex flex-col gap-4">
            <FilterTabs
              label="History by kind"
              tabs={[
                {
                  key: 'all',
                  label: 'Everything',
                  href: PATH,
                  current: !group,
                  count: group ? undefined : list.total,
                },
                ...HISTORY_GROUPS.slice(0, 4).map((item) => ({
                  key: item.prefix,
                  label: item.label,
                  href: hrefWithQuery(PATH, { about: item.prefix }),
                  current: group === item.prefix,
                })),
              ]}
            />
            <FilterBar
              action={PATH}
              label="Filter the history"
              activeCount={countActiveFilters(filters)}
            >
              <Field label="About">
                <Select name="about" defaultValue={group ?? ''}>
                  <option value="">Everything</option>
                  {HISTORY_GROUPS.map((item) => (
                    <option key={item.prefix} value={item.prefix}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="From">
                <DateField name="from" defaultValue={from ?? ''} />
              </Field>
              <Field label="To">
                <DateField name="to" defaultValue={to ?? ''} />
              </Field>
              <Field label="Search">
                <Input name="q" type="search" defaultValue="" />
              </Field>
            </FilterBar>
            <ListTable
              caption="History"
              list={list}
              columns={columns}
              rowKey={(row) => row.id}
              hrefFor={pageHrefBuilder(PATH, filters)}
              empty={<EmptyState title="Nothing matches">Change or clear the filters.</EmptyState>}
            />
          </div>
        </SectionCard>

        <SectionCard title="History of a record">
          <AuditTrail entries={list.items} initial={3} />
        </SectionCard>
      </div>
    </>
  );
}
