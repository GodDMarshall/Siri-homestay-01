// Things awaiting the client's confirmation, for the owner's dashboard (/admin/confirm).
//
// Items 1 to 10 follow the "To confirm" list at the end of
// docs/source/PROPERTY_FACTS.md, in the same order. The remaining items come from notes
// elsewhere in that file and from the build contract. This module is for the dashboard
// only: it is never rendered on a public page, so it may name things the public site
// leaves out (the lawn figure, Wi-Fi), though it still states no prices.

export type ConfirmTopic =
  | 'rooms'
  | 'booking'
  | 'contact'
  | 'estate'
  | 'experiences'
  | 'photographs'
  | 'location'
  | 'identity';

/** Where the open question was recorded. */
export type ConfirmOrigin = 'confirm-list' | 'facts-note' | 'build-contract';

export interface ConfirmItem {
  id: string;
  /** Position in the dashboard list. 1 to 10 match the facts file. */
  number: number;
  topic: ConfirmTopic;
  origin: ConfirmOrigin;
  question: string;
  whyItMatters: string;
  /** What the website does until the answer arrives. */
  meanwhile: string;
  /** Catalogue ids of the photographs the question is about, if any. */
  mediaIds?: readonly string[];
}

export const confirmTopicLabels: Record<ConfirmTopic, string> = {
  rooms: 'Villas and rooms',
  booking: 'Booking details',
  contact: 'Contact details',
  estate: 'The estate',
  experiences: 'Food and activities',
  photographs: 'Photographs',
  location: 'Location',
  identity: 'Logo and identity',
};

export interface ConfirmIntro {
  heading: string;
  lead: string;
}

export const confirmIntro: ConfirmIntro = {
  heading: 'Waiting for your confirmation',
  lead: 'The website publishes only what you have told us, what the photographs show, and what your own website says. These are the points we could not settle from that material. Until you answer, the website does what is written under each one.',
};

export const confirmItems: readonly ConfirmItem[] = [
  {
    id: 'photographs-to-villas',
    number: 1,
    topic: 'rooms',
    origin: 'confirm-list',
    question:
      'Which photographs belong to which villa? Are the five villas alike, or are they different sizes?',
    whyItMatters:
      'Guests want to see the villa they will stay in. Nothing supplied links a photograph to a villa, so the website cannot say which is which.',
    meanwhile:
      'The photographed rooms appear as three room journeys with working titles: The Timber Room, The Garden Room and The White Room. The website says that the homestay assigns the villa when it confirms a stay.',
  },
  {
    id: 'guests-tariff-times',
    number: 2,
    topic: 'booking',
    origin: 'confirm-list',
    question:
      'How many guests and which beds does each villa have? What are the current tariffs and what do they include? What are the check-in and check-out times?',
    whyItMatters:
      'These are the first things a guest asks, and none of them could be settled from the material supplied.',
    meanwhile:
      'The website gives no guest numbers, bed sizes, prices or times, and asks guests to enquire. The two tariffs from the 2022 packages page are stored as unpublished drafts under Rates.',
  },
  {
    id: 'contact-details',
    number: 3,
    topic: 'contact',
    origin: 'confirm-list',
    question: 'Which name, phone numbers and email address should appear on the new website?',
    whyItMatters:
      'Guests will call and write to whatever is printed. A wrong number loses the enquiry.',
    meanwhile:
      'The website shows the name, the two phone numbers and the email address from your contact page as edited in October 2026. It shows no WhatsApp button until you tell us which number is on WhatsApp.',
  },
  {
    id: 'lawn-size',
    number: 4,
    topic: 'estate',
    origin: 'confirm-list',
    question:
      'Your note gives the lawn as 1,000 sq ft, which looks too small in the photographs. How large is it?',
    whyItMatters:
      'The photographs show a lawn that holds a volleyball court. A wrong figure would mislead guests.',
    meanwhile: 'The website describes the lawn and gives no size.',
    mediaIds: ['lawn-day', 'lawn-night'],
  },
  {
    id: 'activities-and-wifi',
    number: 5,
    topic: 'experiences',
    origin: 'confirm-list',
    question:
      'Are these still offered today: campfire, barbecue, cycling, cricket, indoor games, the estate walk, Malnad meals, and TV in every room? Is there Wi-Fi?',
    whyItMatters:
      'These come from pages of your website last edited between 2018 and 2022. Guests will plan around them.',
    meanwhile:
      'Each one appears as an "Ask us" item, never as a promise. Wi-Fi is mentioned only in the list of things guests are invited to ask about.',
  },
  {
    id: 'house-rules',
    number: 6,
    topic: 'booking',
    origin: 'confirm-list',
    question: 'What are the house rules and the cancellation terms?',
    whyItMatters: 'Guests need to know them before they commit to dates.',
    meanwhile:
      'The website publishes no rules or terms. It says the homestay will tell guests both before they confirm.',
  },
  {
    id: 'licence-number',
    number: 7,
    topic: 'estate',
    origin: 'confirm-list',
    question: 'What is the homestay licence number, and should it be displayed?',
    whyItMatters: 'Some guests look for a licence number as a sign that a homestay is registered.',
    meanwhile: 'The website says "licensed homestay" and gives no number.',
  },
  {
    id: 'photographs-needed',
    number: 8,
    topic: 'photographs',
    origin: 'confirm-list',
    question:
      "Can you send photographs of the pond, the dining hall from outside, the kitchen, each villa's door and interior, and a wide daytime view? Is there any video? Can you send the full-resolution originals of the 2016 photographs and the logo artwork?",
    whyItMatters:
      'There is no photograph of the pond at all, and the 2016 photographs are small, which limits how large the website can show them.',
    meanwhile:
      'The pond is described in words only. The website uses the 23 photographs from your website and the 7 phone photographs sent in November 2026.',
  },
  {
    id: 'people-in-photographs',
    number: 9,
    topic: 'photographs',
    origin: 'confirm-list',
    question:
      'Do the people who can be seen in some of the photographs agree to appear on the website?',
    whyItMatters:
      'People should not be shown on a public website without their agreement. Two photographs show people at a distance: the courtyard at dusk and the bed of The Timber Room. A few others show a small part of a person, such as a reflection in a bathroom mirror.',
    meanwhile:
      'All of these photographs are in use, and each is marked in the photograph data. If consent is not given, tell us and they will be cropped, retouched or replaced.',
    mediaIds: [
      'ext-courtyard-dusk',
      'timber-bed',
      'ext-wide-day',
      'timber-wardrobe',
      'bath-beige',
      'dining',
    ],
  },
  {
    id: 'map-pin',
    number: 10,
    topic: 'location',
    origin: 'confirm-list',
    question: 'Can you send a map pin for the property?',
    whyItMatters: 'Most guests find their way with a map on their phone.',
    meanwhile:
      'The Finding us page links to a maps search for the name and address, and shows a road sketch redrawn from your 2016 location graphic.',
  },
  {
    id: 'dining-hall-photograph',
    number: 11,
    topic: 'photographs',
    origin: 'facts-note',
    question: 'Is the dining room in the 2016 photograph the separate dining hall?',
    whyItMatters:
      'You told us there is a separate dining hall. The photograph shows a dining room, and nothing says they are the same place.',
    meanwhile:
      'The website states that there is a separate dining hall, and captions the photograph only as a dining room at the homestay.',
    mediaIds: ['dining'],
  },
  {
    id: 'alienation-wording',
    number: 12,
    topic: 'estate',
    origin: 'facts-note',
    question:
      'Is this wording right for the 1.12 acres: land converted from agricultural to non-agricultural use?',
    whyItMatters:
      'Alienation is a legal term. The website explains it in plain words and the explanation must be correct.',
    meanwhile: 'The estate page shows 1.12 acres as alienated land with that one-line explanation.',
  },
  {
    id: 'logo-approval',
    number: 13,
    topic: 'identity',
    origin: 'build-contract',
    question: 'Do you approve the redrawn logo?',
    whyItMatters:
      'The existing logo file is too small to reuse, so its roof line and leaf motif were redrawn. It is your identity and needs your approval.',
    meanwhile: 'The website uses the redrawn logo.',
  },
];

export function getConfirmItem(id: string): ConfirmItem | undefined {
  return confirmItems.find((item) => item.id === id);
}
