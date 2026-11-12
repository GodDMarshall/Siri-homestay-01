// The privacy notice for the enquiry form, and what the homestay confirms in its reply.
//
// The notice describes what the system in docs/ARCHITECTURE.md actually does (sections
// 6 and 8) and nothing more. It claims no legal certification. If the enquiry form, the
// stored columns or the cookies change, change this file in the same piece of work.

import { type PhoneNumber, site } from '@/content/site';

export interface PolicyListItem {
  label: string;
  detail: string;
  /** True when the guest may leave the field empty. */
  optional?: boolean;
}

export type PrivacySectionId =
  'what-we-collect' | 'why' | 'who-sees-it' | 'technical' | 'payments' | 'your-choices';

export interface PolicySection {
  id: PrivacySectionId;
  heading: string;
  paragraphs: readonly string[];
  items?: readonly PolicyListItem[];
}

export interface PrivacyNotice {
  eyebrow: string;
  heading: string;
  summary: string;
  /** ISO date on which the notice was last checked against the system. */
  lastReviewed: string;
  lastReviewedLabel: string;
  sections: readonly PolicySection[];
  /** Where to ask for correction or deletion. Always read from site.ts. */
  contact: {
    phones: readonly PhoneNumber[];
    email: string;
  };
}

export const privacyNotice: PrivacyNotice = {
  eyebrow: 'Privacy',
  heading: 'What the enquiry form collects, and why',
  summary:
    'From guests, this website collects personal details in one place only: the enquiry form. This page says what the form asks for, who sees it, and how to have it corrected or deleted.',
  lastReviewed: '2026-11-12',
  lastReviewedLabel: '12 November 2026',
  sections: [
    {
      id: 'what-we-collect',
      heading: 'What we collect',
      paragraphs: ['When you send an enquiry, we keep the details below.'],
      items: [
        {
          label: 'Your name',
          detail: 'So we know who we are replying to.',
        },
        {
          label: 'Your phone number',
          detail: 'So we can call or message you about your stay.',
        },
        {
          label: 'Your email address',
          detail: 'Optional. We reply by email only if you give one.',
          optional: true,
        },
        {
          label: 'Your dates',
          detail: 'The day you plan to arrive and the day you plan to leave.',
        },
        {
          label: 'Number of guests',
          detail: 'Adults and children, and how many villas you would like.',
        },
        {
          label: 'Your message',
          detail: 'Anything else you choose to tell us.',
        },
        {
          label: 'The room you were looking at',
          detail: 'If you enquire from a room page, we note which one.',
        },
        {
          label: 'Your consent',
          detail: 'We record the time at which you agreed to this notice.',
        },
      ],
    },
    {
      id: 'why',
      heading: 'Why we collect it',
      paragraphs: [
        'We use these details to answer your enquiry and, if you go ahead, to manage your booking.',
        'We do not use them for advertising.',
      ],
    },
    {
      id: 'who-sees-it',
      heading: 'Who sees it',
      paragraphs: [
        "Your enquiry is stored in this website's own database and shown in the homestay's private dashboard. Only the homestay's owner and staff can sign in to it.",
        'If email notifications are switched on, a copy of your enquiry is emailed to the homestay, and an acknowledgement may be sent to the email address you gave.',
        'We do not sell your details or pass them to advertisers.',
      ],
    },
    {
      id: 'technical',
      heading: 'Technical data and cookies',
      paragraphs: [
        'To stop abuse of the form, we keep a one-way hash of your IP address. The address itself is never stored.',
        'With each enquiry we also keep the browser description that your browser sends.',
        'This website sets no advertising cookies and no analytics cookies. It loads no third-party scripts, fonts or embedded maps.',
        "There is one sign-in cookie. It is set only for the owner and staff when they sign in to the owner's dashboard, and guests never receive it.",
        'If you use the Reduce motion switch, a small cookie named sh_motion remembers that choice for one year. It holds only the word "reduce" and says nothing about who you are. Switching motion back on removes it.',
        'The link to a maps search opens another website, which has its own privacy terms.',
      ],
    },
    {
      id: 'payments',
      heading: 'Payments',
      paragraphs: [
        'No payment details are collected on this website. It has no payment page and never asks for card or bank details.',
      ],
    },
    {
      id: 'your-choices',
      heading: 'Correcting or deleting your details',
      paragraphs: [
        'Ask us by phone or by email, and we will correct or delete the details you sent.',
        'Please tell us the name and phone number you used, or your enquiry reference, so that we can find your enquiry.',
        "Unless you ask, your enquiry stays in the homestay's records until the homestay removes it.",
      ],
    },
  ],
  contact: {
    phones: site.contact.phones,
    email: site.contact.email,
  },
};

export function getPrivacySection(id: PrivacySectionId): PolicySection | undefined {
  return privacyNotice.sections.find((section) => section.id === id);
}

/** Wording for the consent tick box on the enquiry form. */
export const enquiryConsentText =
  'I agree that Siri Homestay may use these details to reply to my enquiry and manage my booking, as described in the privacy notice.';

export type BeforeYouBookId = 'availability' | 'tariff' | 'times' | 'house-rules';

export interface BeforeYouBookItem {
  id: BeforeYouBookId;
  title: string;
  text: string;
}

export interface BeforeYouBookIntro {
  heading: string;
  intro: string;
  /** Closing line under the list. */
  closing: string;
}

export const beforeYouBookIntro: BeforeYouBookIntro = {
  heading: 'What we confirm in our reply',
  intro:
    'Sending an enquiry does not make a booking and does not hold any dates. When we reply, we confirm these things.',
  closing: 'No payment is taken on this website.',
};

export const beforeYouBook: readonly BeforeYouBookItem[] = [
  {
    id: 'availability',
    title: 'Availability',
    text: 'We check our calendar and tell you whether villas are free for your dates.',
  },
  {
    id: 'tariff',
    title: 'Tariff',
    text: 'This website shows no prices. We quote the tariff for your dates and your group, and tell you what it includes.',
  },
  {
    id: 'times',
    title: 'Check-in and check-out times',
    text: 'We tell you the check-in and check-out times when we confirm your stay.',
  },
  {
    id: 'house-rules',
    title: 'House rules',
    text: 'We tell you the house rules and the cancellation terms before you confirm.',
  },
];
