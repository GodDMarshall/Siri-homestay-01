// The five villas and the three photographed "room journeys".
//
// What is known: there are five villas (owner's notes). The 2016 photographs show
// several interiors and bathrooms, but nothing supplied says which photograph belongs
// to which villa. So nothing here says "this is Villa 3": the rooms carry working
// titles, every description is limited to what a photograph shows, and photographs are
// referred to by their id in docs/source/PHOTO_CATALOG.md.

import { type Provenance } from '@/content/facts';

export const roomSlugs = ['timber-room', 'garden-room', 'white-room'] as const;

export type RoomSlug = (typeof roomSlugs)[number];

/** Something a visitor can see in the named photographs. */
export interface VisibleFeature extends Provenance {
  id: string;
  label: string;
  /** A short qualifier, e.g. where the feature was seen. */
  detail?: string;
  /** Catalogue ids of the photographs that show it. Never empty. */
  mediaIds: readonly string[];
}

/** Something not yet confirmed, which guests are invited to ask about. */
export interface AskItem {
  id: string;
  label: string;
  /** A question the guest can put to the homestay. */
  question: string;
}

/** A statement of fact about the villas or their photographs. */
export interface OverviewStatement extends Provenance {
  id: string;
  text: string;
}

export interface VillasOverview {
  eyebrow: string;
  heading: string;
  statements: readonly OverviewStatement[];
  /** How enquiring works. This describes the process, not the property. */
  enquiryNote: string;
  photographed: {
    heading: string;
    intro: string;
    features: readonly VisibleFeature[];
  };
  askWhenYouEnquire: {
    heading: string;
    intro: string;
    items: readonly AskItem[];
  };
  journeys: {
    heading: string;
    intro: string;
  };
}

export const villasOverview: VillasOverview = {
  eyebrow: 'Stay',
  heading: 'Five villas, and the rooms we have photographed',
  statements: [
    {
      id: 'five-villas',
      text: 'Siri Homestay has five villas.',
      source: 'D',
      status: 'A',
    },
    {
      id: 'photographs',
      text: 'Our photographs show several of their rooms and bathrooms. We have not yet matched each photograph to a villa, so we do not present any room as a particular villa.',
      source: 'P16',
      status: 'A',
    },
  ],
  enquiryNote:
    'Tell us how many villas you need and how many people are coming. We assign the villas when we confirm your stay.',
  photographed: {
    heading: 'In the rooms we have photographed',
    intro:
      'Everything in this list can be seen in the photographs. Something seen in one room may not be in every villa.',
    features: [
      {
        id: 'bed',
        label: 'Double bed with a dark wood frame',
        mediaIds: ['timber-bed', 'timber-bed-side', 'garden-bed', 'white-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'wardrobe',
        label: 'Wardrobe',
        mediaIds: ['timber-window', 'timber-wardrobe', 'white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'dressing-table',
        label: 'Dressing table with a mirror',
        mediaIds: ['timber-wardrobe', 'white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'sofa-chair',
        label: 'Sofa chair',
        mediaIds: ['timber-bed', 'timber-bed-side', 'garden-bed', 'white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'ceiling-fan',
        label: 'Ceiling fan',
        mediaIds: ['timber-bed', 'timber-bed-side'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'wall-tv',
        label: 'Wall-mounted TV',
        detail: 'Seen in two of the photographed rooms.',
        mediaIds: ['garden-door-view', 'rose-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'windows',
        label: 'Large picture windows and sliding glass doors',
        mediaIds: ['timber-window', 'timber-bed', 'garden-bed', 'garden-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'tiled-floor',
        label: 'Glossy tiled floors',
        mediaIds: ['garden-bed', 'garden-door-view', 'white-bed', 'rose-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'timber-ceiling',
        label: 'Timber-panelled ceiling',
        detail: 'Seen in some of the rooms.',
        mediaIds: ['timber-bed', 'timber-window', 'garden-door-view', 'rose-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'bathroom',
        label: 'Attached bathroom with a shower and a counter-top basin',
        detail: 'The basin sits on a granite shelf.',
        mediaIds: ['timber-wardrobe', 'bath-beige', 'bath-grey', 'bath-slate'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'western-wc',
        label: 'Western WC',
        detail: 'Seen in the grey and slate bathrooms.',
        mediaIds: ['bath-grey', 'bath-slate'],
        source: 'P16',
        status: 'A',
      },
    ],
  },
  askWhenYouEnquire: {
    heading: 'Ask us when you enquire',
    intro:
      'We have not confirmed these details for this website yet. We would rather tell you directly than guess here.',
    items: [
      {
        id: 'guests-per-villa',
        label: 'Guests in each villa',
        question: 'How many guests does each villa sleep?',
      },
      {
        id: 'bed-arrangements',
        label: 'Bed arrangements',
        question: 'What are the bed arrangements for our group?',
      },
      {
        id: 'tariff',
        label: 'Tariff and what it includes',
        question: 'What is the tariff for our dates, and what does it include?',
      },
      {
        id: 'times',
        label: 'Check-in and check-out times',
        question: 'What are the check-in and check-out times?',
      },
      {
        id: 'hot-water',
        label: 'Hot water',
        question: 'Is there hot water, and at what times?',
      },
      {
        id: 'wifi',
        label: 'Wi-Fi',
        question: 'Is there Wi-Fi?',
      },
    ],
  },
  journeys: {
    heading: 'Three rooms to walk into',
    intro:
      'Each journey starts at a doorway and leads to the bed, using only our own photographs. The titles are working names for the photographed rooms, not villa names.',
  },
};

/** How sure we are that a room's photographs show one and the same room. */
export type RoomConfidence = 'sure' | 'likely' | 'partly';

export interface RoomVerification {
  confidence: RoomConfidence;
  note: string;
}

/** Whether the doorway photograph is known to be this room's own door. */
export type DoorwayMatch = 'likely' | 'unconfirmed';

export interface RoomDoorway {
  mediaId: string;
  /** Name of the region in the photograph manifest that marks the door opening. */
  region: 'door';
  caption: string;
  match: DoorwayMatch;
  /** Plain statement of what the doorway photograph is, for display near it. */
  note: string;
}

/** One step of walking in: a photograph, a heading and one or two sentences. */
export interface RoomBeat {
  id: string;
  mediaId: string;
  heading: string;
  text: string;
}

export interface RoomBathroom {
  /** May be empty: no bathroom photograph has been matched to the Garden Room. */
  mediaIds: readonly string[];
  text: string;
  /** Present when the link between the photographs and this room is not established. */
  note?: string;
}

export interface RoomJourney extends Provenance {
  slug: RoomSlug;
  /** Working title, not a villa name. */
  title: string;
  kicker: string;
  summary: string;
  doorway: RoomDoorway;
  /** Catalogue id of the focal bed photograph. */
  hero: string;
  sequence: readonly RoomBeat[];
  features: readonly VisibleFeature[];
  bathroom: RoomBathroom;
  /** Every photograph grouped with this room, hero first. */
  gallery: readonly string[];
  verification: RoomVerification;
}

const UNCONFIRMED_DOOR_NOTE =
  'This photograph shows a villa entrance at the homestay. We have not confirmed that it is the door of this room.';

export const roomJourneys: readonly RoomJourney[] = [
  {
    slug: 'timber-room',
    title: 'The Timber Room',
    kicker: 'A sloping timber ceiling, and windows on two walls.',
    summary:
      'A double bed with a dark wood headboard stands under a sloping, timber-panelled ceiling. Windows on two walls look out to grass, trees and a neighbouring villa. The photographs also show a wardrobe, a dressing table with a mirror, a sofa chair and a beige-tiled bathroom.',
    doorway: {
      mediaId: 'ext-door-path',
      region: 'door',
      caption: 'An open wooden door beside a picture window, on the stone path between villas.',
      match: 'unconfirmed',
      note: UNCONFIRMED_DOOR_NOTE,
    },
    hero: 'timber-bed',
    sequence: [
      {
        id: 'door',
        mediaId: 'ext-door-path',
        heading: 'The door',
        text: 'A wooden door stands open beside a picture window. A path of stone pavers set in grass runs past it towards another villa.',
      },
      {
        id: 'bed',
        mediaId: 'timber-bed',
        heading: 'The bed under the timber ceiling',
        text: 'The bed has a dark wood headboard, white linen and a magenta throw. Above it the timber ceiling follows the slope of the roof.',
      },
      {
        id: 'other-side',
        mediaId: 'timber-bed-side',
        heading: 'From the other side',
        text: 'The same room from the other side, with a bedside table and a sofa chair. The window looks over stone paving with grass between the stones.',
      },
      {
        id: 'window',
        mediaId: 'timber-window',
        heading: 'The window wall',
        text: 'Seen from the bed, a wide picture window takes up most of one wall and looks out to the trees. A wardrobe and a desk stand beside it.',
      },
      {
        id: 'wardrobe',
        mediaId: 'timber-wardrobe',
        heading: 'Wardrobe and dressing table',
        text: 'A two-door wardrobe stands next to a dressing table with a mirror and drawers. The bathroom is through the door beside them.',
      },
      {
        id: 'bathroom',
        mediaId: 'bath-beige',
        heading: 'The bathroom',
        text: 'Beige stone-look tiles, a shower, and a white counter-top basin on a granite shelf under a mirror. A window lets in daylight.',
      },
    ],
    features: [
      {
        id: 'bed',
        label: 'Double bed with a dark wood headboard',
        mediaIds: ['timber-bed', 'timber-bed-side'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'timber-ceiling',
        label: 'Timber-panelled ceiling',
        mediaIds: ['timber-bed', 'timber-bed-side', 'timber-window'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'ceiling-fan',
        label: 'Ceiling fan',
        mediaIds: ['timber-bed', 'timber-bed-side'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'windows',
        label: 'Picture windows on two walls',
        mediaIds: ['timber-bed', 'timber-window'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'sofa-chair',
        label: 'Sofa chair',
        mediaIds: ['timber-bed', 'timber-bed-side'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'bedside-table',
        label: 'Bedside table',
        mediaIds: ['timber-bed-side'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'wardrobe',
        label: 'Wardrobe',
        mediaIds: ['timber-window', 'timber-wardrobe'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'dressing-table',
        label: 'Dressing table with a mirror',
        mediaIds: ['timber-wardrobe'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'bathroom',
        label: 'Attached bathroom with a shower and a counter-top basin',
        mediaIds: ['timber-wardrobe', 'bath-beige'],
        source: 'P16',
        status: 'A',
      },
    ],
    bathroom: {
      mediaIds: ['bath-beige'],
      text: 'The bathroom opens off the room: you can see it through the door in the wardrobe photograph. It has beige stone-look tiles, a shower and a counter-top basin on a granite shelf.',
    },
    gallery: ['timber-bed', 'timber-bed-side', 'timber-window', 'timber-wardrobe', 'bath-beige'],
    verification: {
      confidence: 'sure',
      note: 'We are sure these photographs show one room. The same timber ceiling, curtains and bed throw appear in each, and the beige bathroom is visible through the door in the wardrobe photograph.',
    },
    source: 'P16',
    status: 'A',
  },
  {
    slug: 'garden-room',
    title: 'The Garden Room',
    kicker: 'Sliding glass doors, green curtains and a garden outside.',
    summary:
      'A double bed with a dark frame stands beside three-panel sliding glass doors that look onto the garden. The curtains are green and the floor is glossy white tile. From inside, the open door looks onto a courtyard of stone and grass.',
    doorway: {
      mediaId: 'ext-entrance',
      region: 'door',
      caption:
        'An open doorway at the top of stone steps, next to a picture window with green curtains.',
      match: 'likely',
      note: 'This is likely the door of this room: the green curtains and the water trough under the window match the photographs taken inside.',
    },
    hero: 'garden-bed',
    sequence: [
      {
        id: 'door',
        mediaId: 'ext-entrance',
        heading: 'The door',
        text: 'Dark stone steps lead up to an open wooden door. Beside it, under a pergola, a picture window shows green curtains and the end of a bed.',
      },
      {
        id: 'bed',
        mediaId: 'garden-bed',
        heading: 'The bed by the glass doors',
        text: 'The bed has a dark frame and white linen, with a table at each side. Three-panel sliding glass doors fill the wall next to it, and a green curtain is drawn back.',
      },
      {
        id: 'looking-out',
        mediaId: 'garden-door-view',
        heading: 'Looking back out',
        text: 'From inside, the open door frames a courtyard of stone and grass and the next villa. A TV is mounted on a dark wood panel, and the ceiling above is timber.',
      },
    ],
    features: [
      {
        id: 'bed',
        label: 'Double bed with a dark frame',
        mediaIds: ['garden-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'sliding-doors',
        label: 'Three-panel sliding glass doors',
        mediaIds: ['garden-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'windows',
        label: 'Picture windows with green curtains',
        mediaIds: ['ext-entrance', 'garden-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'tiled-floor',
        label: 'Glossy white tiled floor',
        mediaIds: ['garden-bed', 'garden-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'sofa-chair',
        label: 'Sofa chair',
        mediaIds: ['garden-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'bedside-tables',
        label: 'Bedside tables',
        mediaIds: ['garden-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'wall-tv',
        label: 'Wall-mounted TV',
        mediaIds: ['garden-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'timber-ceiling',
        label: 'Timber-panelled ceiling',
        mediaIds: ['garden-door-view'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'pergola',
        label: 'Pergola and a water trough outside the window',
        mediaIds: ['ext-entrance'],
        source: 'P16',
        status: 'A',
      },
    ],
    bathroom: {
      mediaIds: [],
      text: "We do not have a photograph of this room's bathroom.",
      note: 'The bathroom photographs elsewhere on this website show other bathrooms at the homestay. Ask us about this room when you enquire.',
    },
    gallery: ['garden-bed', 'ext-entrance', 'garden-door-view'],
    verification: {
      confidence: 'likely',
      note: 'These photographs likely show one room, but we are not certain. Green curtains appear in all three, and the entrance photograph and the view out of the open door share the water trough under the window.',
    },
    source: 'P16',
    status: 'A',
  },
  {
    slug: 'white-room',
    title: 'The White Room',
    kicker: 'White walls, dark wood furniture and a glossy floor.',
    summary:
      'A double bed with a dark wood headboard and white linen stands in a white-walled room. In the corner are a wardrobe, a dressing table with a red-framed mirror and a sofa chair, beside a white panelled door. The floor is glossy white tile.',
    doorway: {
      mediaId: 'ext-path-night',
      region: 'door',
      caption: 'The stone path at night, leading between two villas to a lit entrance.',
      match: 'unconfirmed',
      note: UNCONFIRMED_DOOR_NOTE,
    },
    hero: 'white-bed',
    sequence: [
      {
        id: 'door',
        mediaId: 'ext-path-night',
        heading: 'The path to the door',
        text: 'At night a path of stone pavers runs between two villas, with bamboo on both sides. At the far end a lamp shines above a lit entrance.',
      },
      {
        id: 'bed',
        mediaId: 'white-bed',
        heading: 'The bed',
        text: 'A double bed with a dark wood headboard and white linen, with flowers on the tables at either side. The walls are white and the floor is glossy tile.',
      },
      {
        id: 'dresser',
        mediaId: 'white-dresser',
        heading: 'Wardrobe and dressing table',
        text: 'A tall wardrobe, a dressing table with a red-framed mirror and a sofa chair stand in the corner, beside a white panelled door.',
      },
      {
        id: 'bathroom',
        mediaId: 'bath-grey',
        heading: 'A bathroom at the homestay',
        text: 'Grey tiles, a wall-hung WC, a counter-top basin under a mirror and a tall window. We are confirming which villa this bathroom belongs to.',
      },
    ],
    features: [
      {
        id: 'bed',
        label: 'Double bed with a dark wood headboard',
        mediaIds: ['white-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'wardrobe',
        label: 'Wardrobe',
        mediaIds: ['white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'dressing-table',
        label: 'Dressing table with a red-framed mirror',
        mediaIds: ['white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'sofa-chair',
        label: 'Sofa chair',
        mediaIds: ['white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'bedside-tables',
        label: 'Bedside tables',
        mediaIds: ['white-bed'],
        source: 'P16',
        status: 'A',
      },
      {
        id: 'tiled-floor',
        label: 'Glossy white tiled floor',
        mediaIds: ['white-bed', 'white-dresser'],
        source: 'P16',
        status: 'A',
      },
    ],
    bathroom: {
      mediaIds: ['bath-grey', 'bath-slate'],
      text: 'Each of these bathrooms has a western WC, a counter-top basin under a mirror and a tall window. One is tiled in grey, the other in multi-colour slate.',
      note: 'These photographs show bathrooms at the homestay. We are confirming which villa each one belongs to, so neither is presented as the bathroom of this room.',
    },
    gallery: ['white-bed', 'white-dresser', 'bath-grey', 'bath-slate'],
    verification: {
      confidence: 'partly',
      note: 'The two bedroom photographs show one room. Which bathroom belongs to it is not known.',
    },
    source: 'P16',
    status: 'A',
  },
];

export function isRoomSlug(value: string): value is RoomSlug {
  return (roomSlugs as readonly string[]).includes(value);
}

export function getRoomJourney(slug: string): RoomJourney | undefined {
  return roomJourneys.find((room) => room.slug === slug);
}

/** An interior that belongs to none of the three journeys. Offered in galleries only. */
export interface ExtraInteriorView extends Provenance {
  mediaId: string;
  caption: string;
  note: string;
}

export const extraInteriorViews: readonly ExtraInteriorView[] = [
  {
    mediaId: 'rose-door-view',
    caption:
      'Inside looking out: a timber ceiling, rose curtains, a wall-mounted TV and an open door to the path.',
    note: 'This is a fourth interior. We have not matched it to a villa or to any of the three room journeys.',
    source: 'P16',
    status: 'A',
  },
];

/** Shown wherever the 2016 room photographs appear. */
export const photographyNote =
  'The room photographs date from 2016. The gardens have grown since then, and the bamboo is now a tall screen.';

/** Shown beside the enquiry link on a room journey page. */
export const roomEnquiryNote =
  'When you enquire from this page we note the room you were looking at. We assign the villa when we confirm your stay.';
