// Food, things to do, the lawn and practical comforts.
//
// Status A items are stated as fact. Status B items come from pages of the homestay's
// website last edited between 2018 and 2022: each one is worded as something to ask
// about, never as a promise. Fishing and bus-stand pick-up are status C in
// docs/source/PROPERTY_FACTS.md and are deliberately absent.

import { type PageIntro, type Provenance } from '@/content/facts';

export interface ExperienceItem extends Provenance {
  id: string;
  title: string;
  text: string;
  /** Catalogue ids of photographs that show it. Absent when there is none. */
  mediaIds?: readonly string[];
}

export type ExperienceSectionId = 'food' | 'on-the-property' | 'lawn-evenings' | 'comforts';

export interface ExperienceSection {
  id: ExperienceSectionId;
  heading: string;
  intro: string;
  items: readonly ExperienceItem[];
}

export const experiencesIntro: PageIntro = {
  eyebrow: 'Food and days',
  heading: 'What there is to eat and do',
  lead: 'Some of this we can show you in photographs. The rest comes from our older pages, so we ask you to check it with us when you enquire.',
  source: 'W-act',
  status: 'B',
};

/** Label for the badge on status B items. */
export const askUsLabel = 'Ask us';

/** Explains the "Ask us" badge wherever status B items are listed. */
export const askUsNote =
  'We are confirming which of the items marked "Ask us" are offered at present. Please ask when you enquire, and we will tell you what applies to your stay.';

export const food: ExperienceSection = {
  id: 'food',
  heading: 'Food',
  intro:
    'The estate has its own kitchen and a separate dining hall. Please ask us about meals when you enquire.',
  items: [
    {
      id: 'malnad-food',
      title: 'Malnad home cooking',
      text: 'Ask us about Malnad (Malenadu) home food, vegetarian and non-vegetarian, for breakfast, lunch and dinner. We will tell you which meals are offered during your stay.',
      source: 'W-act',
      status: 'B',
      alsoIn: ['W-pkg'],
    },
    {
      id: 'breakfast',
      title: 'South Indian and continental breakfast',
      text: 'Ask us about breakfast when you enquire, South Indian or continental.',
      source: 'W-pkg',
      status: 'B',
    },
    {
      id: 'dining-hall',
      title: 'Dining hall and kitchen',
      text: 'There is a separate dining hall on the estate, and the kitchen is on site.',
      source: 'D',
      status: 'A',
    },
    {
      id: 'dining-room',
      title: 'A dining room',
      text: 'Our photograph from 2016 shows a dining room with a wooden table for six, a crockery cabinet, a refrigerator and a wash basin, under a timber ceiling.',
      source: 'P16',
      status: 'A',
      mediaIds: ['dining'],
    },
  ],
};

export const thingsToDo: ExperienceSection = {
  id: 'on-the-property',
  heading: 'Things to do on the property',
  intro:
    'The volleyball net is on the lawn, as the photographs show. For everything else in this list, please ask us when you enquire.',
  items: [
    {
      id: 'volleyball',
      title: 'Volleyball on the lawn',
      text: 'A volleyball net stands on the lawn.',
      source: 'W-act',
      status: 'A',
      alsoIn: ['P26'],
      mediaIds: ['lawn-day', 'lawn-night'],
    },
    {
      id: 'campfire',
      title: 'Campfire',
      text: 'Ask us about a campfire when you enquire.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'barbecue',
      title: 'Barbecue',
      text: 'Ask us whether a barbecue can be arranged for your stay.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'cricket',
      title: 'Cricket',
      text: 'Ask us about playing cricket.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'cycling',
      title: 'Cycling',
      text: 'Ask us about cycling in the coffee plantation.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'indoor-games',
      title: 'Indoor games',
      text: 'Ask us about indoor games: chess, carrom and ludo.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'estate-walk',
      title: 'A walk through the coffee estate',
      text: 'Ask us about a walk through the coffee estate.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'playground',
      title: 'Playground',
      text: 'Ask us about the playground if you are bringing children.',
      source: 'W-act',
      status: 'B',
    },
    {
      id: 'tv',
      title: 'TV with a satellite connection',
      text: 'A wall-mounted TV appears in two of the room photographs. Ask us about a TV with a satellite connection in your villa.',
      source: 'W-act',
      status: 'B',
      alsoIn: ['P16'],
      mediaIds: ['garden-door-view', 'rose-door-view'],
    },
  ],
};

export const lawnEvenings: ExperienceSection = {
  id: 'lawn-evenings',
  heading: 'Evenings on the lawn',
  intro: 'These photographs of the lawn are from November 2026.',
  items: [
    {
      id: 'parasols',
      title: 'Parasols and tables',
      text: 'Garden parasols with tables stand around the lawn, and stepping stones cross the grass.',
      source: 'P26',
      status: 'A',
      mediaIds: ['lawn-day', 'lawn-parasol'],
    },
    {
      id: 'lit-at-night',
      title: 'Lit after dark',
      text: 'At night the lawn is lit by flood lamps.',
      source: 'P26',
      status: 'A',
      mediaIds: ['lawn-night'],
    },
  ],
};

export const practicalComforts: ExperienceSection = {
  id: 'comforts',
  heading: 'Practical comforts',
  intro: 'A few things that are useful to know before you come.',
  items: [
    {
      id: 'power-backup',
      title: 'Power backup',
      text: 'A 7.5 kW generator and a 4 kW UPS back up the power supply.',
      source: 'D',
      status: 'A',
      alsoIn: ['W-act'],
    },
    {
      id: 'parking',
      title: 'Parking area',
      text: 'There is a paved parking area beside the villas.',
      source: 'P26',
      status: 'A',
      mediaIds: ['parking-a', 'parking-b'],
    },
    {
      id: 'staff',
      title: 'Staff on site',
      text: 'The staff quarters are on the property.',
      source: 'D',
      status: 'A',
    },
  ],
};

/** The sections in page order. */
export const experienceSections: readonly ExperienceSection[] = [
  food,
  thingsToDo,
  lawnEvenings,
  practicalComforts,
];

export function getExperienceSection(id: ExperienceSectionId): ExperienceSection | undefined {
  return experienceSections.find((section) => section.id === id);
}
