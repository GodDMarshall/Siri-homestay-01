'use server';

import { z } from 'zod';
import { adminAction, ownerAction, refused, saved, savedAndGo } from '@/lib/admin/action';
import {
  formCheckbox,
  formChoice,
  formDate,
  formOptionalRupees,
  formOptionalText,
  formText,
  formUnitIds,
  formWholeNumber,
} from '@/lib/admin/fields';
import {
  createBlock,
  createEnquiry,
  getReservation,
  listEnquiries,
  setEnquiryStatus,
  setReservationStatus,
} from '@/lib/booking';

const schema = z.object({
  guest: z.object({ fullName: formText({ label: 'a name', min: 2, max: 120 }) }),
  startsOn: formDate('the first night'),
  endsOn: formDate('the day it ends'),
  adults: formWholeNumber({ label: 'the number of adults', min: 1, max: 40 }),
  unitIds: formUnitIds(),
  outcome: formChoice(
    ['stay', 'go', 'refuse', 'block', 'missing', 'transition', 'fault', 'enquire', 'answer'],
    'what should happen',
  ),
  amount: formOptionalRupees({ label: 'the amount' }),
  notes: formOptionalText({ label: 'the notes', max: 200 }),
  agree: formCheckbox(),
});

export const kitAction = adminAction(schema, async (input, { actor, ipHash }) => {
  switch (input.outcome) {
    case 'stay':
      return saved(
        `Saved for ${input.guest.fullName}: ${input.adults} adults, amount ${input.amount ?? 'none'}, agree ${input.agree}.`,
      );
    case 'go':
      return savedAndGo('/admin/account', `Kit check saved for ${input.guest.fullName}.`);
    case 'refuse':
      return refused('The page itself refused this.', {
        fieldErrors: { notes: ['Write something else here.'] },
      });
    case 'block':
      await createBlock(
        {
          unitIds: input.unitIds,
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          reason: 'Kit check',
        },
        actor,
        ipHash,
      );
      return saved('Dates blocked.');
    case 'missing':
      await getReservation('00000000-0000-4000-8000-000000000000');
      return saved('unreachable');
    case 'transition':
      await setReservationStatus(input.unitIds[0] ?? '', { status: 'checked_out' }, actor, ipHash);
      return saved('unreachable');
    case 'enquire':
      await createEnquiry(
        {
          guest: { fullName: input.guest.fullName, phone: '+91 00000 09999' },
          checkIn: input.startsOn,
          checkOut: input.endsOn,
          adults: input.adults,
          consent: true,
        },
        actor,
        ipHash,
      );
      return saved('Enquiry created.');
    case 'answer': {
      const list = await listEnquiries({ status: 'new', pageSize: 1 });
      const first = list.items[0];
      if (!first) return refused('No new enquiry.');
      await setEnquiryStatus(first.id, 'contacted', actor, ipHash);
      return saved('Enquiry answered.');
    }
    default:
      throw new Error('A fault on purpose.');
  }
});

export const kitOwnerAction = ownerAction(z.object({}), async () => saved('The owner did it.'), {
  confirm: true,
});
