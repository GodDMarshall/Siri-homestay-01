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

const LIST = '/admin/account/kit/enquiries';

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
