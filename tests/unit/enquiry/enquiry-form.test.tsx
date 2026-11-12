// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EnquiryForm } from '@/components/booking/enquiry-form';
import { enquiryConsentText } from '@/content/policies';
import { site } from '@/content/site';
import {
  ENQUIRY_FIELDS,
  FIELD_IDS,
  FORM_TOKEN_FIELD,
  HONEYPOT_FIELD,
  ROOM_FIELD,
} from '@/lib/enquiry/constants';
import { initialEnquiryState, type EnquiryFormState } from '@/lib/enquiry/form-state';
import type { EnquiryFormValues } from '@/lib/enquiry/values';

afterEach(cleanup);

const TYPED: EnquiryFormValues = {
  fullName: 'Test Guest Form',
  phone: '+91 00000 16180',
  email: 'test.guest.form@example.com',
  checkIn: '2027-02-14',
  checkOut: '2027-02-16',
  adults: '3',
  children: '1',
  villas: '2',
  message: 'Is breakfast included?',
  room: 'timber-room',
  consent: true,
};

function show(state: Partial<EnquiryFormState> = {}) {
  const initialState = { ...initialEnquiryState('v1.test.token.value'), ...state };
  return render(
    <EnquiryForm
      action={async (previous) => previous}
      initialState={initialState}
      today="2027-01-10"
      consentText={enquiryConsentText}
      villasHint="There are five villas."
      paymentNote="No payment is taken on this website."
      roomTitle={initialState.values.room ? 'The Timber Room' : null}
    />,
  );
}

function control(field: keyof typeof FIELD_IDS): HTMLInputElement {
  const element = document.getElementById(FIELD_IDS[field]);
  if (!element) throw new Error(`No control for ${field}`);
  return element as HTMLInputElement;
}

describe('the form as first shown', () => {
  it('has a labelled control for every field, and no summary', () => {
    show();
    for (const field of ENQUIRY_FIELDS) {
      const element = control(field);
      expect(element.getAttribute('name')).toBe(field);
      expect(element.labels?.length ?? 0).toBeGreaterThan(0);
      expect(element.getAttribute('aria-invalid')).toBeNull();
    }
    expect(screen.queryByTestId('enquiry-summary')).toBeNull();
  });

  it('helps the keyboard and the browser fill it in', () => {
    show();
    expect(control('fullName').getAttribute('autocomplete')).toBe('name');
    expect(control('phone').getAttribute('type')).toBe('tel');
    expect(control('phone').getAttribute('autocomplete')).toBe('tel');
    expect(control('phone').getAttribute('inputmode')).toBe('tel');
    expect(control('email').getAttribute('type')).toBe('email');
    expect(control('email').getAttribute('autocomplete')).toBe('email');
    expect(control('adults').getAttribute('inputmode')).toBe('numeric');
    expect(control('checkIn').getAttribute('type')).toBe('date');
    // Labels, never placeholders.
    for (const field of ENQUIRY_FIELDS)
      expect(control(field).getAttribute('placeholder')).toBeNull();
  });

  it('bounds the dates from today at the property, by the default limits', () => {
    show();
    expect(control('checkIn').min).toBe('2027-01-10');
    expect(control('checkIn').max).toBe('2028-01-10');
    expect(control('checkOut').min).toBe('2027-01-11');
    expect(control('checkOut').max).toBe('2028-02-09');
  });

  it('bounds the guests and the villas', () => {
    show();
    expect([control('adults').min, control('adults').max]).toEqual(['1', '40']);
    expect([control('children').min, control('children').max]).toEqual(['0', '40']);
    expect([control('villas').min, control('villas').max]).toEqual(['1', '5']);
    expect(control('adults').value).toBe('2');
    expect(control('villas').value).toBe('1');
  });

  it('starts with consent unticked and links the privacy notice from its wording', () => {
    show();
    const consent = control('consent');
    expect(consent.type).toBe('checkbox');
    expect(consent.checked).toBe(false);
    const link = screen.getByRole('link', { name: /privacy notice/ });
    expect(link.getAttribute('href')).toBe('/privacy');
    // The consent sentence is the content's own, whole.
    expect(consent.closest('label')?.textContent).toContain(enquiryConsentText.replace(/\.$/, ''));
  });

  it('posts without the browser’s own validation getting in the way of the server’s messages', () => {
    show();
    const form = screen.getByRole('form', { name: 'Enquiry' }) as HTMLFormElement;
    expect(form.noValidate).toBe(true);
  });

  it('carries the token, the room and a trap no person can reach', () => {
    const { container } = show({ values: { ...TYPED } });
    const hidden = (name: string) =>
      container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    expect(hidden(FORM_TOKEN_FIELD)?.value).toBe('v1.test.token.value');
    expect(hidden(FORM_TOKEN_FIELD)?.type).toBe('hidden');
    expect(hidden(ROOM_FIELD)?.value).toBe('timber-room');

    const trap = hidden(HONEYPOT_FIELD);
    expect(trap?.value).toBe('');
    expect(trap?.tabIndex).toBe(-1);
    expect(trap?.getAttribute('autocomplete')).toBe('off');
    expect(trap?.closest('[aria-hidden="true"]')).not.toBeNull();
    // Hidden by a style sheet, not by an attribute a robot can read.
    expect(trap?.type).toBe('text');
    expect(trap?.hidden).toBe(false);
  });

  it('says nothing about availability', () => {
    const { container } = show({ values: { ...TYPED } });
    expect(screen.queryByTestId('availability-hint')).toBeNull();
    expect(container.textContent).not.toMatch(/villas? free/i);
    expect(screen.getByTestId('stay-note').textContent).toBe(
      '2 nights: Sun 14 Feb to Tue 16 Feb 2027',
    );
  });
});

describe('after the server found problems', () => {
  const INVALID: Partial<EnquiryFormState> = {
    status: 'invalid',
    attempt: 1,
    values: { ...TYPED, phone: '12', checkOut: '2027-02-14', consent: false },
    fieldErrors: {
      phone: 'Enter a phone number with its STD or country code, for example +91 98765 43210.',
      checkOut: 'Check-out must be after check-in.',
      consent: 'Tick the box to agree before you send your enquiry.',
    },
  };

  it('keeps everything the visitor typed', () => {
    show(INVALID);
    expect(control('fullName').value).toBe('Test Guest Form');
    expect(control('phone').value).toBe('12');
    expect(control('email').value).toBe('test.guest.form@example.com');
    expect(control('checkIn').value).toBe('2027-02-14');
    expect(control('checkOut').value).toBe('2027-02-14');
    expect(control('adults').value).toBe('3');
    expect(control('children').value).toBe('1');
    expect(control('villas').value).toBe('2');
    expect(control('message').value).toBe('Is breakfast included?');
    expect(control('consent').checked).toBe(false);
  });

  it('ties each message to its control', () => {
    show(INVALID);
    for (const field of ['phone', 'checkOut', 'consent'] as const) {
      const element = control(field);
      expect(element.getAttribute('aria-invalid')).toBe('true');
      const ids = (element.getAttribute('aria-describedby') ?? '').split(' ');
      const errorId = `${FIELD_IDS[field]}-error`;
      expect(ids).toContain(errorId);
      expect(document.getElementById(errorId)?.textContent).toBe(INVALID.fieldErrors?.[field]);
    }
    expect(control('fullName').getAttribute('aria-invalid')).toBeNull();
  });

  it('summarises them in an alert that can take focus and links to each field', () => {
    show(INVALID);
    const summary = screen.getByTestId('enquiry-summary');
    expect(summary.getAttribute('role')).toBe('alert');
    expect(summary.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(summary);
    expect(summary.textContent).toContain('3 answers need your attention');
    expect(summary.textContent).toContain('Your enquiry has not been sent yet.');
    const links = within(summary).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      `#${FIELD_IDS.phone}`,
      `#${FIELD_IDS.checkOut}`,
      `#${FIELD_IDS.consent}`,
    ]);
    expect(links[0]?.textContent).toBe(INVALID.fieldErrors?.phone);
  });

  it('counts one problem in the singular', () => {
    show({
      ...INVALID,
      fieldErrors: { consent: 'Tick the box to agree before you send your enquiry.' },
    });
    expect(screen.getByTestId('enquiry-summary').textContent).toContain(
      'One answer needs your attention',
    );
  });

  it('shows a problem with the form as a whole, with the phone numbers', () => {
    show({
      ...INVALID,
      fieldErrors: {},
      formErrors: ['This enquiry could not be filed. Please phone us instead.'],
    });
    const summary = screen.getByTestId('enquiry-summary');
    expect(summary.textContent).toContain('Your enquiry could not be sent');
    expect(summary.textContent).toContain(
      'This enquiry could not be filed. Please phone us instead.',
    );
    for (const phone of site.contact.phones) {
      expect(within(summary).getByRole('link', { name: phone.display }).getAttribute('href')).toBe(
        `tel:${phone.tel}`,
      );
    }
  });

  it('takes a message away once the visitor changes that answer, and leaves the others', () => {
    show(INVALID);
    fireEvent.change(control('phone'), { target: { value: '+91 00000 16180' } });
    expect(control('phone').getAttribute('aria-invalid')).toBeNull();
    expect(document.getElementById(`${FIELD_IDS.phone}-error`)).toBeNull();
    expect(control('checkOut').getAttribute('aria-invalid')).toBe('true');
    expect(control('consent').getAttribute('aria-invalid')).toBe('true');

    fireEvent.click(control('consent'));
    expect(control('consent').checked).toBe(true);
    expect(document.getElementById(`${FIELD_IDS.consent}-error`)).toBeNull();
    // What the server said stays in the summary until the form is sent again.
    expect(screen.getByTestId('enquiry-summary').textContent).toContain(
      '3 answers need your attention',
    );
  });

  it('treats the two dates as one answer: moving check-in clears a message under check-out', () => {
    show(INVALID);
    fireEvent.change(control('checkIn'), { target: { value: '2027-02-10' } });
    expect(control('checkOut').getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByTestId('stay-note').textContent).toBe(
      '4 nights: Wed 10 Feb to Sun 14 Feb 2027',
    );
  });

  it('treats adults and children as one answer', () => {
    show({
      ...INVALID,
      fieldErrors: {
        adults: 'One enquiry can cover up to 40 guests. For a larger group, please phone us.',
      },
    });
    expect(control('adults').getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(control('children'), { target: { value: '0' } });
    expect(control('adults').getAttribute('aria-invalid')).toBeNull();
  });

  it('says a plain sentence when the dates are the wrong way round and nothing else is wrong', () => {
    show({ values: { ...TYPED, checkOut: '2027-02-13' } });
    expect(screen.getByTestId('stay-note').textContent).toBe('Check-out must be after check-in.');
  });
});

describe('when the page had gone stale', () => {
  it('asks for the form once more and keeps the answers', () => {
    show({ status: 'ask_again', attempt: 1, values: { ...TYPED } });
    const summary = screen.getByTestId('enquiry-summary');
    expect(summary.textContent).toContain('Please send your enquiry once more');
    expect(summary.textContent).toContain('Nothing you typed has been lost');
    expect(control('fullName').value).toBe('Test Guest Form');
    expect(control('consent').checked).toBe(true);
  });
});

describe('when a rate limit was reached', () => {
  it('says when to try again and gives the phone numbers', () => {
    show({
      status: 'limited',
      attempt: 1,
      values: { ...TYPED },
      limit: { scope: 'address', minutes: 25 },
    });
    const summary = screen.getByTestId('enquiry-summary');
    expect(summary.textContent).toContain('We cannot take another enquiry just now');
    expect(summary.textContent).toContain('from your connection');
    expect(summary.textContent).toContain('try again in about 25 minutes');
    expect(summary.textContent).toContain('Your enquiry has not been sent.');
    for (const phone of site.contact.phones) {
      expect(within(summary).getByRole('link', { name: phone.display }).getAttribute('href')).toBe(
        `tel:${phone.tel}`,
      );
    }
    expect(control('message').value).toBe('Is breakfast included?');
  });

  it('does not blame the visitor for the site-wide limit', () => {
    show({ status: 'limited', attempt: 1, limit: { scope: 'site', minutes: 4 } });
    const text = screen.getByTestId('enquiry-summary').textContent ?? '';
    expect(text).not.toContain('your connection');
    expect(text).toContain('try again in about 4 minutes');
  });
});

describe('when the enquiry could not be saved', () => {
  it('says so plainly, keeps the answers, and offers the phones and a written email', () => {
    show({ status: 'unavailable', attempt: 1, values: { ...TYPED } });
    const summary = screen.getByTestId('enquiry-summary');
    expect(summary.getAttribute('role')).toBe('alert');
    expect(summary.textContent).toContain('Your enquiry has not been saved');
    expect(summary.textContent).toContain('this enquiry has not reached us');
    expect(summary.textContent).toContain('Everything you typed is still in the form below');

    for (const phone of site.contact.phones) {
      expect(within(summary).getByRole('link', { name: phone.display }).getAttribute('href')).toBe(
        `tel:${phone.tel}`,
      );
    }

    const href = screen.getByTestId('enquiry-mailto').getAttribute('href') ?? '';
    expect(href.startsWith(`mailto:${site.contact.email}?`)).toBe(true);
    const body = decodeURIComponent(href.split('body=')[1] ?? '');
    for (const expected of [
      'Name: Test Guest Form',
      'Phone: +91 00000 16180',
      'Email: test.guest.form@example.com',
      'Check-in date: Sun 14 Feb 2027',
      'Check-out date: Tue 16 Feb 2027 (2 nights)',
      'Adults: 3',
      'Children: 1',
      'Villas: 2',
      'Room I was looking at: The Timber Room',
      'Is breakfast included?',
    ]) {
      expect(body).toContain(expected);
    }

    expect(control('fullName').value).toBe('Test Guest Form');
    expect(control('phone').value).toBe('+91 00000 16180');
    expect(control('checkIn').value).toBe('2027-02-14');
    expect(control('message').value).toBe('Is breakfast included?');
    expect(control('consent').checked).toBe(true);
  });
});
