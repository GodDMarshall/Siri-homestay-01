// The estate in facts, and the provenance vocabulary every content module shares.
// Each value traces to a row of docs/source/PROPERTY_FACTS.md. Status C rows of that
// file never appear in src/content. See docs/CONTENT.md before changing anything here.

/** Where a statement comes from. The codes are the ones used in PROPERTY_FACTS.md. */
export const SOURCE_CODES = [
  'D',
  'P26',
  'P16',
  'W-home',
  'W-contact',
  'W-act',
  'W-pkg',
  'W-attr',
  'W-map',
] as const;

export type SourceCode = (typeof SOURCE_CODES)[number];

/**
 * A: stated by the owner in November 2026, visible in a supplied photograph, or on a
 * page of the homestay's website edited in October 2026. Published as fact.
 * B: on an older page of the homestay's website. Published only as something to ask
 * about, never as a promise.
 */
export const FACT_STATUSES = ['A', 'B'] as const;

export type FactStatus = (typeof FACT_STATUSES)[number];

/** Carried by every public fact so pages can treat status B differently. */
export interface Provenance {
  source: SourceCode;
  status: FactStatus;
  /** Other sources that say or show the same thing. */
  alsoIn?: readonly SourceCode[];
}

/** Plain descriptions of the source codes, for the dashboard and for documentation. */
export const sourceLabels: Record<SourceCode, string> = {
  D: "The owner's notes of 12 November 2026",
  P26: 'Photographs supplied on 12 November 2026',
  P16: "Photographs from the homestay's website, uploaded in 2016",
  'W-home': 'Home page of sirihomestay.in, edited in October 2026',
  'W-contact': 'Contact page of sirihomestay.in, edited in October 2026',
  'W-act': 'Activities page of sirihomestay.in, last edited in 2018',
  'W-pkg': 'Packages page of sirihomestay.in, last edited in 2022',
  'W-attr': 'Local attractions page of sirihomestay.in, last edited in 2018',
  'W-map': 'Location graphic on sirihomestay.in, drawn in 2016',
};

export interface StatusLabel {
  /** Short text for a badge. */
  label: string;
  /** What the status means, in one sentence. */
  meaning: string;
}

export const statusLabels: Record<FactStatus, StatusLabel> = {
  A: {
    label: 'Stated or shown',
    meaning:
      "Stated by the owner in November 2026, visible in a photograph, or on a page of the homestay's website edited in October 2026.",
  },
  B: {
    label: 'Ask us',
    meaning:
      "From an older page of the homestay's website. Published only as something to ask about, and listed for the owner to confirm.",
  },
};

export type EstateFactId =
  | 'total-area'
  | 'alienated-land'
  | 'licence'
  | 'villas'
  | 'dining-hall'
  | 'kitchen'
  | 'lawn'
  | 'pond'
  | 'staff-quarters'
  | 'power-backup';

export interface EstateFact extends Provenance {
  id: EstateFactId;
  label: string;
  value: string;
  /** One sentence a guest can read on its own. */
  note: string;
  /** Catalogue ids of photographs that show the thing. Absent when none exists. */
  mediaIds?: readonly string[];
  /** Caption to use with mediaIds when the photograph needs a careful description. */
  mediaCaption?: string;
}

export const estateFacts: readonly EstateFact[] = [
  {
    id: 'total-area',
    label: 'Total area',
    value: '4.28 acres',
    note: 'Siri Homestay stands on 4.28 acres at Joladal, Chikkamagaluru.',
    source: 'D',
    status: 'A',
  },
  {
    id: 'alienated-land',
    label: 'Alienated land',
    value: '1.12 acres',
    note: '1.12 acres are alienated, the Karnataka term for land converted from agricultural to non-agricultural use.',
    source: 'D',
    status: 'A',
  },
  {
    id: 'licence',
    label: 'Licence',
    value: 'Licensed homestay',
    note: 'Siri Homestay holds a homestay licence.',
    source: 'D',
    status: 'A',
  },
  {
    id: 'villas',
    label: 'Villas',
    value: 'Five',
    note: 'There are five villas, and we assign them when we confirm a stay.',
    source: 'D',
    status: 'A',
    mediaIds: ['ext-villas-day', 'ext-villa-gable'],
    mediaCaption: 'Villas at the homestay, in photographs from 2016.',
  },
  {
    id: 'dining-hall',
    label: 'Dining',
    value: 'Separate dining hall',
    note: 'The estate has a separate dining hall.',
    source: 'D',
    status: 'A',
    mediaIds: ['dining'],
    mediaCaption: 'A dining room at the homestay, in a photograph from 2016.',
  },
  {
    id: 'kitchen',
    label: 'Kitchen',
    value: 'On site',
    note: 'The homestay has its own kitchen on the property.',
    source: 'D',
    status: 'A',
  },
  {
    id: 'lawn',
    label: 'Lawn',
    value: 'Lawn with a volleyball net',
    note: 'The lawn has a volleyball net and garden parasols with tables, and it is lit by flood lamps at night.',
    source: 'D',
    status: 'A',
    alsoIn: ['P26'],
    mediaIds: ['lawn-day', 'lawn-night'],
    mediaCaption: 'The lawn by day and by night, in photographs from November 2026.',
  },
  {
    id: 'pond',
    label: 'Pond',
    value: 'About 15,000 sq ft',
    note: 'The estate has a pond of about 15,000 sq ft, which we do not yet have a photograph of.',
    source: 'D',
    status: 'A',
  },
  {
    id: 'staff-quarters',
    label: 'Staff',
    value: 'Quarters on the property',
    note: 'The staff quarters are on the property, so staff are on site.',
    source: 'D',
    status: 'A',
  },
  {
    id: 'power-backup',
    label: 'Power backup',
    value: '7.5 kW generator and 4 kW UPS',
    note: 'A 7.5 kW generator and a 4 kW UPS back up the power supply.',
    source: 'D',
    status: 'A',
    alsoIn: ['W-act'],
  },
];

export function getEstateFact(id: EstateFactId): EstateFact | undefined {
  return estateFacts.find((fact) => fact.id === id);
}

export type EstateFactGroupId = 'land-and-licence' | 'buildings' | 'grounds' | 'services';

/** How the estate page arranges the facts. Every fact belongs to exactly one group. */
export interface EstateFactGroup {
  id: EstateFactGroupId;
  heading: string;
  factIds: readonly EstateFactId[];
}

export const estateFactGroups: readonly EstateFactGroup[] = [
  {
    id: 'land-and-licence',
    heading: 'Land and licence',
    factIds: ['total-area', 'alienated-land', 'licence'],
  },
  {
    id: 'buildings',
    heading: 'Villas, dining and kitchen',
    factIds: ['villas', 'dining-hall', 'kitchen'],
  },
  {
    id: 'grounds',
    heading: 'Lawn and pond',
    factIds: ['lawn', 'pond'],
  },
  {
    id: 'services',
    heading: 'Staff and power',
    factIds: ['staff-quarters', 'power-backup'],
  },
];

/** One cell of the "estate at a glance" strip: a large figure over a small label. */
export interface GlanceItem extends Provenance {
  id: string;
  figure: string;
  label: string;
  /** The estate facts this cell summarises. */
  factIds: readonly EstateFactId[];
}

export const estateAtAGlance: readonly GlanceItem[] = [
  {
    id: 'area',
    figure: '4.28 acres',
    label: 'Total area',
    factIds: ['total-area'],
    source: 'D',
    status: 'A',
  },
  {
    id: 'villas',
    figure: 'Five',
    label: 'Villas',
    factIds: ['villas'],
    source: 'D',
    status: 'A',
  },
  {
    id: 'dining',
    figure: 'Separate',
    label: 'Dining hall',
    factIds: ['dining-hall'],
    source: 'D',
    status: 'A',
  },
  {
    id: 'pond',
    figure: 'About 15,000 sq ft',
    label: 'Pond',
    factIds: ['pond'],
    source: 'D',
    status: 'A',
  },
  {
    id: 'power',
    figure: '7.5 kW',
    label: 'Generator, with a 4 kW UPS',
    factIds: ['power-backup'],
    source: 'D',
    status: 'A',
  },
  {
    id: 'licence',
    figure: 'Licensed',
    label: 'Homestay',
    factIds: ['licence'],
    source: 'D',
    status: 'A',
  },
];

/** Heading and opening line for the estate page. */
export interface PageIntro extends Provenance {
  eyebrow: string;
  heading: string;
  lead: string;
}

export const estateIntro: PageIntro = {
  eyebrow: 'The estate',
  heading: 'Five villas on 4.28 acres',
  lead: 'Siri Homestay is a licensed homestay at Joladal, Chikkamagaluru. These are the facts of the land and what stands on it.',
  source: 'D',
  status: 'A',
};

export type SettingStatementId = 'plantation' | 'western-ghats' | 'sounds' | 'family' | 'hosts';

/** What the homestay says about its setting on its own home page, rewritten plainly. */
export interface SettingStatement extends Provenance {
  id: SettingStatementId;
  heading: string;
  text: string;
}

export const settingStatements: readonly SettingStatement[] = [
  {
    id: 'plantation',
    heading: 'Inside a coffee plantation',
    text: 'Our home sits within a coffee plantation, with greenery on every side.',
    source: 'W-home',
    status: 'A',
  },
  {
    id: 'western-ghats',
    heading: 'Pepper, coffee and the Western Ghats',
    text: 'The woods around us are planted with pepper and coffee. The Western Ghats of Karnataka surround us.',
    source: 'W-home',
    status: 'A',
  },
  {
    id: 'sounds',
    heading: 'Crickets at night, birds in the morning',
    text: 'You go to bed to the sound of crickets and wake up to birdsong.',
    source: 'W-home',
    status: 'A',
  },
  {
    id: 'family',
    heading: 'Made to feel like family',
    text: 'We want you to feel like one of the family while you are here, and to share the culture and hospitality of Chikkamagaluru with you.',
    source: 'W-home',
    status: 'A',
  },
  {
    id: 'hosts',
    heading: 'Hosts who know the area',
    text: 'We can tell you about the well-known places around Chikkamagaluru, and we look out for your safety and comfort during your stay.',
    source: 'W-home',
    status: 'A',
  },
];
