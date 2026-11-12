// Identity, contact details and navigation. Every value traces to
// docs/source/PROPERTY_FACTS.md; the status letter is noted where it matters.

export interface PhoneNumber {
  /** As printed for people. */
  display: string;
  /** For tel: links, E.164. */
  tel: string;
}

export interface NavItem {
  href: string;
  label: string;
}

export const site = {
  name: 'Siri Homestay',
  /** Five villas (client, Nov 2026) set within a coffee plantation (client's website). */
  tagline: 'Five villas in the coffee country of Chikkamagaluru',
  description:
    'Siri Homestay is a licensed homestay of five villas on 4.28 acres at Joladal, Chikkamagaluru, set among coffee and pepper in the Western Ghats.',
  locale: 'en-IN',

  address: {
    lines: ['Siri Homestay', 'Joladal', 'Chikkamagaluru 577101', 'Karnataka, India'],
    locality: 'Joladal',
    district: 'Chikkamagaluru',
    /** The spelling most guests search for; used once per page for findability. */
    districtCommonSpelling: 'Chikmagalur',
    region: 'Karnataka',
    postalCode: '577101',
    countryCode: 'IN',
    country: 'India',
  },

  /**
   * From the home and contact pages of sirihomestay.in as edited in October 2026
   * (status A, awaiting the client's confirmation for the new site).
   */
  contact: {
    person: 'Ganesh',
    phones: [
      { display: '+91 98454 51273', tel: '+919845451273' },
      { display: '+91 99017 69567', tel: '+919901769567' },
    ] satisfies PhoneNumber[],
    email: 'sirihomestayjoldhal@gmail.com',
    /**
     * Digits only, with country code, for a wa.me link. Null until the client says
     * which number is on WhatsApp: the site shows no WhatsApp button while it is null.
     */
    whatsapp: null as string | null,
  },

  /** No map pin was supplied, so the site links to a maps search instead of a coordinate. */
  mapsSearchUrl:
    'https://www.google.com/maps/search/?api=1&query=Siri+Homestay+Joladal+Chikmagalur+577101',

  nav: [
    { href: '/explore', label: 'Walk through' },
    { href: '/stay', label: 'Stay' },
    { href: '/estate', label: 'The estate' },
    { href: '/experiences', label: 'Food and days' },
    { href: '/gallery', label: 'Gallery' },
    { href: '/location', label: 'Finding us' },
    { href: '/contact', label: 'Contact' },
  ] satisfies NavItem[],

  enquire: { href: '/enquire', label: 'Enquire' } satisfies NavItem,
} as const;

export type Site = typeof site;
