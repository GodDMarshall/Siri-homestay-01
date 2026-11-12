import { describe, expect, it } from 'vitest';
import { site } from '@/content/site';
import {
  describeWait,
  enquiryMailtoHref,
  fieldsWithErrors,
  initialEnquiryState,
  mapBookingErrors,
  minutesFromSeconds,
} from '@/lib/enquiry/form-state';
import { EMPTY_ENQUIRY_VALUES, type EnquiryFormValues } from '@/lib/enquiry/values';

const VALUES: EnquiryFormValues = {
  fullName: 'Test Guest Draft',
  phone: '+91 00000 27182',
  email: 'test.guest.draft@example.com',
  checkIn: '2027-02-14',
  checkOut: '2027-02-16',
  adults: '4',
  children: '2',
  villas: '2',
  message: 'Is breakfast included?\r\nWe arrive by road & leave early.',
  room: 'garden-room',
  consent: true,
};

/** What a mail program would show for a mailto: link. */
function draftOf(href: string): { to: string; subject: string; body: string } {
  const [address = '', query = ''] = href.replace(/^mailto:/, '').split('?');
  const params = new URLSearchParams(query.replace(/\+/g, '%2B'));
  return { to: address, subject: params.get('subject') ?? '', body: params.get('body') ?? '' };
}

describe('a first form', () => {
  it('starts idle, with two adults, no children and one villa', () => {
    expect(initialEnquiryState('token')).toEqual({
      status: 'idle',
      attempt: 0,
      fieldErrors: {},
      formErrors: [],
      values: EMPTY_ENQUIRY_VALUES,
      formToken: 'token',
      limit: null,
    });
    expect(EMPTY_ENQUIRY_VALUES).toMatchObject({ adults: '2', children: '0', villas: '1' });
  });

  it('carries the room the visitor came from', () => {
    expect(initialEnquiryState('token', { room: 'white-room' }).values.room).toBe('white-room');
  });
});

describe('the booking core’s messages under the form’s fields', () => {
  it('puts each message under the field the visitor sees', () => {
    expect(
      mapBookingErrors({
        'guest.fullName': ['Enter a name.'],
        'guest.phone': ['Enter a phone number with its STD or country code.'],
        'guest.email': ['Enter an email address like name@example.com.'],
        checkIn: ['Check-in cannot be in the past. Choose today or a later date.'],
        checkOut: ['The shortest stay is 2 nights. Choose a later check-out.'],
        adults: ['One enquiry can cover up to 40 guests. For a larger group, please phone us.'],
        children: ['The number of children must be 500 or fewer.'],
        unitsRequested: ['You can ask for up to 4 villas in one enquiry.'],
        message: ['Keep your message to 2000 characters or fewer.'],
        consent: ['Please tick the box to agree to be contacted about this enquiry.'],
      }),
    ).toEqual({
      fieldErrors: {
        fullName: 'Enter a name.',
        phone: 'Enter a phone number with its STD or country code.',
        email: 'Enter an email address like name@example.com.',
        checkIn: 'Check-in cannot be in the past. Choose today or a later date.',
        checkOut: 'The shortest stay is 2 nights. Choose a later check-out.',
        adults: 'One enquiry can cover up to 40 guests. For a larger group, please phone us.',
        children: 'The number of children must be 500 or fewer.',
        villas: 'You can ask for up to 4 villas in one enquiry.',
        message: 'Keep your message to 2000 characters or fewer.',
        consent: 'Please tick the box to agree to be contacted about this enquiry.',
      },
      formErrors: [],
    });
  });

  it('keeps the first message of a field', () => {
    expect(mapBookingErrors({ checkIn: ['First.', 'Second.'] }).fieldErrors).toEqual({
      checkIn: 'First.',
    });
  });

  it('turns a message about something the visitor cannot change into a message about the form', () => {
    expect(
      mapBookingErrors(
        {
          channelCode: ['This enquiry could not be filed. Please phone us instead.'],
          roomTypeId: ['That kind of room is not offered at the moment. Choose another.'],
          preferredRoom: [],
        },
        ['Something about the whole form.'],
      ),
    ).toEqual({
      fieldErrors: {},
      formErrors: [
        'Something about the whole form.',
        'This enquiry could not be filed. Please phone us instead.',
        'That kind of room is not offered at the moment. Choose another.',
      ],
    });
  });

  it('lists the fields in the order of the form', () => {
    expect(fieldsWithErrors({ consent: 'c', checkOut: 'b', fullName: 'a' })).toEqual([
      'fullName',
      'checkOut',
      'consent',
    ]);
    expect(fieldsWithErrors({})).toEqual([]);
  });
});

describe('how long to wait', () => {
  it('rounds seconds up to whole minutes, never to none', () => {
    expect(minutesFromSeconds(1)).toBe(1);
    expect(minutesFromSeconds(60)).toBe(1);
    expect(minutesFromSeconds(61)).toBe(2);
    expect(minutesFromSeconds(3599)).toBe(60);
    expect(minutesFromSeconds(0)).toBe(1);
  });

  it('says it in words', () => {
    expect(describeWait(1)).toBe('about 1 minute');
    expect(describeWait(25)).toBe('about 25 minutes');
    expect(describeWait(58)).toBe('about an hour');
  });
});

describe('the email that carries the details when the enquiry could not be saved', () => {
  it('is addressed to the homestay and holds everything the visitor typed', () => {
    const draft = draftOf(enquiryMailtoHref(VALUES, 'The Garden Room'));
    expect(draft.to).toBe(site.contact.email);
    expect(draft.subject).toBe('Enquiry for Siri Homestay');
    expect(draft.body.split('\r\n')).toEqual([
      'Enquiry for Siri Homestay',
      '',
      'Name: Test Guest Draft',
      'Phone: +91 00000 27182',
      'Email: test.guest.draft@example.com',
      'Check-in date: Sun 14 Feb 2027',
      'Check-out date: Tue 16 Feb 2027 (2 nights)',
      'Adults: 4',
      'Children: 2',
      'Villas: 2',
      'Room I was looking at: The Garden Room',
      '',
      'Message:',
      'Is breakfast included?\nWe arrive by road & leave early.',
    ]);
  });

  it('leaves out what was not given', () => {
    const draft = draftOf(
      enquiryMailtoHref({ ...VALUES, email: ' ', message: '', children: '', room: '' }),
    );
    expect(draft.body).not.toContain('Email:');
    expect(draft.body).not.toContain('Message:');
    expect(draft.body).not.toContain('Room I was looking at');
    expect(draft.body).toContain('Children: 0');
  });

  it('writes dates that are not dates as they were typed, and never throws', () => {
    const draft = draftOf(enquiryMailtoHref({ ...VALUES, checkIn: '14/02/2027', checkOut: '' }));
    expect(draft.body).toContain('Check-in date: 14/02/2027');
    expect(draft.body).toContain('Check-out date: \r\n');
  });

  it('encodes every character, so nothing typed can add a recipient or a header', () => {
    const href = enquiryMailtoHref({
      ...VALUES,
      fullName: 'Test&cc=someone@example.com',
      message: 'one?bcc=x@example.com\n&subject=changed #anchor',
    });
    expect(href.match(/\?/g)).toHaveLength(1);
    expect(href.match(/&/g)).toHaveLength(1);
    expect(href).not.toContain('#');
    expect(href).not.toMatch(/\s/);
    const draft = draftOf(href);
    expect(draft.subject).toBe('Enquiry for Siri Homestay');
    expect(draft.body).toContain('Name: Test&cc=someone@example.com');
  });

  it('shortens a very long message to keep the link usable, and says so', () => {
    const href = enquiryMailtoHref({ ...VALUES, message: 'A long thought. '.repeat(125) });
    expect(href.length).toBeLessThanOrEqual(1900);
    const draft = draftOf(href);
    expect(draft.body).toContain('A long thought.');
    expect(draft.body).toContain('[Message shortened to fit. Please add the rest.]');
    expect(draft.body).toContain('Villas: 2');
  });

  it('stays usable when a single field was pasted full of text', () => {
    const href = enquiryMailtoHref({ ...VALUES, fullName: 'x'.repeat(5000), message: '' });
    expect(href.length).toBeLessThanOrEqual(1900);
  });
});
