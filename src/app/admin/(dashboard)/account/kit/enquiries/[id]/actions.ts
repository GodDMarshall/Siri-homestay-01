'use server';

import { z } from 'zod';
import { adminAction, saved, savedAndGo } from '@/lib/admin/action';
import { formId, formText } from '@/lib/admin/fields';
import { addEnquiryNote, setEnquiryStatus } from '@/lib/booking';

const LIST = '/admin/account/kit/enquiries';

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
