// The enquiry form as the visitor sees it: every answer as text.
//
// Pure and free of imports, so the client form can use it without pulling the
// validation library or the room content into the page's JavaScript.

import type { EnquiryField } from './constants';

/** The form as text, exactly as the visitor left it. This is what a re-rendered form shows. */
export interface EnquiryFormValues {
  fullName: string;
  phone: string;
  email: string;
  checkIn: string;
  checkOut: string;
  adults: string;
  children: string;
  villas: string;
  message: string;
  /** Room-journey slug from the page the visitor came from; empty when none. */
  room: string;
  consent: boolean;
}

/** A form nobody has typed into yet. */
export const EMPTY_ENQUIRY_VALUES: EnquiryFormValues = {
  fullName: '',
  phone: '',
  email: '',
  checkIn: '',
  checkOut: '',
  adults: '2',
  children: '0',
  villas: '1',
  message: '',
  room: '',
  consent: false,
};

/** One message per field: what is wrong and how to put it right. */
export type EnquiryFieldErrors = Partial<Record<EnquiryField, string>>;
