// Address, road sketch, directions and nearby places.
//
// The road sketch restates the homestay's own location graphic
// (assets-src/brand/location-map-2016.jpg) and nothing else: same road names, same
// junctions, same layout. It carries no scale, no compass and no distances because the
// graphic has none. No map pin was supplied, so the page links to a maps search.

import { type PageIntro, type Provenance } from '@/content/facts';
import { site } from '@/content/site';

export const locationIntro: PageIntro = {
  eyebrow: 'Finding us',
  heading: 'At Joladal Circle, on Mallanduru Road',
  lead: 'Siri Homestay is at Joladal in Chikkamagaluru district, Karnataka. Many guests know the district as Chikmagalur.',
  source: 'W-map',
  status: 'A',
  alsoIn: ['W-contact'],
};

export interface LocationAddress extends Provenance {
  heading: string;
  lines: readonly string[];
  /** The other spellings guests will meet on signboards and in searches. */
  spellingNote: string;
}

export const address: LocationAddress = {
  heading: 'Address',
  lines: site.address.lines,
  spellingNote:
    'Chikkamagaluru is also written Chikmagalur, and Joladal is sometimes written Joldal.',
  source: 'W-contact',
  status: 'A',
  alsoIn: ['D'],
};

export type SketchNodeId =
  | 'bhadra-end'
  | 'homestay'
  | 'joladal-circle'
  | 'thoranamavu-end'
  | 'mallanduru-circle'
  | 'dattapeeta-end'
  | 'kaduru-fork'
  | 'kaduru-end'
  | 'ksrtc-bus-stand'
  | 'bengaluru-fork'
  | 'bengaluru-end'
  | 'mudigere-end';

/**
 * homestay: the property. circle: a named junction. landmark: a named place beside a
 * road. fork: an unnamed point where a road branches. road-end: where a road leaves
 * the sketch, labelled with the place it leads towards.
 */
export type SketchNodeKind = 'homestay' | 'circle' | 'landmark' | 'fork' | 'road-end';

export type SketchLabelSide =
  | 'above'
  | 'below'
  | 'left'
  | 'right'
  | 'above-left'
  | 'above-right'
  | 'below-left'
  | 'below-right';

export interface SketchNode {
  id: SketchNodeId;
  kind: SketchNodeKind;
  /** Null for unnamed forks, which are drawn but not labelled. */
  label: string | null;
  /** Schematic position in a 100 by 100 box, origin at the top left, y downwards. */
  x: number;
  y: number;
  /** Where the label sits relative to the point in the original graphic. */
  labelSide: SketchLabelSide;
}

export interface SketchRoad {
  id: string;
  /** The points the road passes through, in drawing order. */
  nodeIds: readonly SketchNodeId[];
  /** The road's name as printed on the graphic, or null where the graphic gives none. */
  name: string | null;
  /** The place the road is marked as leading towards, if any. */
  towards: string | null;
  /** The road in one sentence, for the text version of the sketch. */
  description: string;
}

export interface RoadSketch extends Provenance {
  title: string;
  /** One-sentence summary for the accessible name of the drawing. */
  summary: string;
  viewBox: { width: 100; height: 100 };
  nodes: readonly SketchNode[];
  roads: readonly SketchRoad[];
  /** Shown under the drawing. */
  caption: string;
}

export const roadSketch: RoadSketch = {
  title: 'Road sketch: finding Siri Homestay',
  summary:
    'A sketch of the roads around Siri Homestay: IG Road, Mallanduru Road, Mallanduru Circle and Joladal Circle, with the homestay marked at Joladal Circle.',
  viewBox: { width: 100, height: 100 },
  nodes: [
    {
      id: 'bhadra-end',
      kind: 'road-end',
      label: 'Towards Bhadra Wildlife Sanctuary',
      x: 18.5,
      y: 63,
      labelSide: 'below-left',
    },
    {
      id: 'homestay',
      kind: 'homestay',
      label: 'Siri Homestay',
      x: 25,
      y: 63,
      labelSide: 'above-left',
    },
    {
      id: 'joladal-circle',
      kind: 'circle',
      label: 'Joladal Circle',
      x: 30,
      y: 63,
      labelSide: 'above-right',
    },
    {
      id: 'thoranamavu-end',
      kind: 'road-end',
      label: 'Towards Thoranamavu',
      x: 30,
      y: 73,
      labelSide: 'below',
    },
    {
      id: 'mallanduru-circle',
      kind: 'circle',
      label: 'Mallanduru Circle',
      x: 73,
      y: 63,
      labelSide: 'right',
    },
    {
      id: 'dattapeeta-end',
      kind: 'road-end',
      label: 'Towards Dattapeeta',
      x: 73,
      y: 36.5,
      labelSide: 'above',
    },
    {
      id: 'kaduru-fork',
      kind: 'fork',
      label: null,
      x: 73,
      y: 55.5,
      labelSide: 'right',
    },
    {
      id: 'kaduru-end',
      kind: 'road-end',
      label: 'Towards Kaduru',
      x: 87,
      y: 46,
      labelSide: 'right',
    },
    {
      id: 'ksrtc-bus-stand',
      kind: 'landmark',
      label: 'KSRTC bus stand',
      x: 68.5,
      y: 75,
      labelSide: 'left',
    },
    {
      id: 'bengaluru-fork',
      kind: 'fork',
      label: null,
      x: 73,
      y: 78,
      labelSide: 'right',
    },
    {
      id: 'bengaluru-end',
      kind: 'road-end',
      label: 'Towards Bengaluru',
      x: 83.5,
      y: 78,
      labelSide: 'right',
    },
    {
      id: 'mudigere-end',
      kind: 'road-end',
      label: 'Towards Mudigere',
      x: 73,
      y: 83,
      labelSide: 'below',
    },
  ],
  roads: [
    {
      id: 'mallanduru-road',
      nodeIds: ['joladal-circle', 'mallanduru-circle'],
      name: 'Mallanduru Road',
      towards: null,
      description: 'Mallanduru Road runs between Mallanduru Circle and Joladal Circle.',
    },
    {
      id: 'towards-bhadra',
      nodeIds: ['joladal-circle', 'homestay', 'bhadra-end'],
      name: null,
      towards: 'Bhadra Wildlife Sanctuary',
      description:
        'From Joladal Circle the road carries on towards Bhadra Wildlife Sanctuary. Siri Homestay is marked on it, right beside the circle.',
    },
    {
      id: 'towards-thoranamavu',
      nodeIds: ['joladal-circle', 'thoranamavu-end'],
      name: null,
      towards: 'Thoranamavu',
      description: 'A second road leaves Joladal Circle towards Thoranamavu.',
    },
    {
      id: 'ig-road-towards-dattapeeta',
      nodeIds: ['mallanduru-circle', 'kaduru-fork', 'dattapeeta-end'],
      name: 'IG Road',
      towards: 'Dattapeeta',
      description: 'From Mallanduru Circle, IG Road continues in one direction towards Dattapeeta.',
    },
    {
      id: 'towards-kaduru',
      nodeIds: ['kaduru-fork', 'kaduru-end'],
      name: null,
      towards: 'Kaduru',
      description: 'A road branches off that stretch of IG Road towards Kaduru.',
    },
    {
      id: 'ig-road-towards-mudigere',
      nodeIds: ['mallanduru-circle', 'bengaluru-fork', 'mudigere-end'],
      name: 'IG Road',
      towards: 'Mudigere',
      description:
        'In the other direction IG Road passes the KSRTC bus stand and continues towards Mudigere.',
    },
    {
      id: 'towards-bengaluru',
      nodeIds: ['bengaluru-fork', 'bengaluru-end'],
      name: null,
      towards: 'Bengaluru',
      description: 'Beyond the bus stand a road branches off IG Road towards Bengaluru.',
    },
  ],
  caption:
    "Redrawn from the homestay's own location graphic. It is a sketch, not a map: it is not to scale and shows no distances.",
  source: 'W-map',
  status: 'A',
};

export interface DirectionStep {
  id: string;
  text: string;
}

export interface Directions extends Provenance {
  heading: string;
  intro: string;
  steps: readonly DirectionStep[];
  /** Things the graphic shows that are not steps on the way. */
  notes: readonly string[];
}

export const directions: Directions = {
  heading: 'The way in words',
  intro: 'These steps say only what the road sketch shows.',
  steps: [
    {
      id: 'ig-road',
      text: 'Start on IG Road. The KSRTC bus stand is on this road.',
    },
    {
      id: 'mallanduru-circle',
      text: 'Go along IG Road to Mallanduru Circle and turn onto Mallanduru Road.',
    },
    {
      id: 'mallanduru-road',
      text: 'Follow Mallanduru Road to Joladal Circle.',
    },
    {
      id: 'joladal-circle',
      text: 'Siri Homestay is at Joladal Circle. The sketch marks it just beyond the circle, on the road that carries on towards Bhadra Wildlife Sanctuary.',
    },
  ],
  notes: [
    'From Joladal Circle, one road goes towards Bhadra Wildlife Sanctuary and another towards Thoranamavu.',
    'IG Road continues towards Dattapeeta, Kaduru, Bengaluru and Mudigere.',
    'Call us if you are unsure of the way.',
  ],
  source: 'W-map',
  status: 'A',
};

export interface MapsLink {
  label: string;
  href: string;
  /** Why this is a search and not a pin. */
  note: string;
}

export const mapsLink: MapsLink = {
  label: 'Open a maps search',
  href: site.mapsSearchUrl,
  note: 'This website has no map pin for the homestay yet, so the link opens a maps search for Siri Homestay, Joladal, Chikmagalur. Please check the result against the address and the road sketch, and call us if you are unsure.',
};

export type NearbyPlaceId =
  | 'mullayanagiri'
  | 'datta-peeta'
  | 'bhadra-wildlife-sanctuary'
  | 'kemmangundi'
  | 'kallathigiri-falls';

export interface NearbyPlace extends Provenance {
  id: NearbyPlaceId;
  name: string;
  /** One or two neutral sentences. No distances. */
  description: string;
  /** Height above sea level, where the homestay's page gives one. */
  elevation?: string;
  /** The only travel time on the site, from the homestay's home page. */
  travelNote?: string;
}

export interface NearbyPlaces {
  heading: string;
  intro: string;
  places: readonly NearbyPlace[];
}

export const nearbyPlaces: NearbyPlaces = {
  heading: 'Places nearby',
  intro:
    'These are well-known places around Chikkamagaluru that we tell our guests about. We give no distances here: ask us about getting to any of them when you enquire, or when you arrive.',
  places: [
    {
      id: 'mullayanagiri',
      name: 'Mullayanagiri',
      description:
        'The highest peak in Karnataka, at 1,930 m. It stands in the Chandra Drona hill range of the Western Ghats.',
      elevation: '1,930 m',
      source: 'W-attr',
      status: 'B',
    },
    {
      id: 'datta-peeta',
      name: 'Datta Peeta, Baba Budangiri',
      description:
        'A hill shrine revered by both Hindus and Muslims. It is known for its laterite cave.',
      source: 'W-attr',
      status: 'B',
    },
    {
      id: 'bhadra-wildlife-sanctuary',
      name: 'Bhadra Wildlife Sanctuary, Muthodi',
      description:
        'A Project Tiger reserve, about a 30-minute drive away. Tiger, gaur, chital and elephant are among its wildlife.',
      travelNote: 'About a 30-minute drive',
      source: 'W-home',
      status: 'A',
      alsoIn: ['W-attr'],
    },
    {
      id: 'kemmangundi',
      name: 'Kemmangundi',
      description:
        'A hill station at 1,434 m on the Baba Budangiri range, surrounded by forest. It is also called K.R. Hills, after Krishnaraja Wodeyar, who made it his summer camp.',
      elevation: '1,434 m',
      source: 'W-attr',
      status: 'B',
    },
    {
      id: 'kallathigiri-falls',
      name: 'Kallathigiri Falls',
      description:
        'A waterfall near Kemmangundi, also known as Kalahasti Falls. An old Veerabhadra temple stands in a gap between the rocks there.',
      source: 'W-attr',
      status: 'B',
    },
  ],
};

export function getNearbyPlace(id: NearbyPlaceId): NearbyPlace | undefined {
  return nearbyPlaces.places.find((place) => place.id === id);
}
