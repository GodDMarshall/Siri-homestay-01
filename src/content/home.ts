// Words for the homepage storyboard (docs/ARCHITECTURE.md, section 11) and for the
// stops of the walk-through at /explore.
//
// Every sentence restates a fact held in facts.ts, rooms.ts, experiences.ts or
// location.ts, or describes what the named photograph shows. `basis` lists the sources
// each scene rests on, so a scene that leans on a status B source can be checked for
// "ask us" wording.

import { type Provenance } from '@/content/facts';
import { site } from '@/content/site';

export interface SceneLink {
  label: string;
  href: string;
}

export type HomeSceneId =
  | 'arrival'
  | 'morning'
  | 'grounds'
  | 'night-path'
  | 'choose-a-door'
  | 'lawn'
  | 'table'
  | 'finding-us'
  | 'enquire';

export interface HomeScene {
  id: HomeSceneId;
  /** Position in the storyboard, 1 to 9. */
  order: number;
  eyebrow: string;
  heading: string;
  /** One or two sentences. */
  text: string;
  /** Catalogue ids of the photographs the scene uses, in order of appearance. */
  mediaIds: readonly string[];
  /** Where the scene leads, when it leads somewhere. */
  link?: SceneLink;
  /** The sources the words rest on. Never empty. */
  basis: readonly Provenance[];
}

export const homeScenes: readonly HomeScene[] = [
  {
    id: 'arrival',
    order: 1,
    eyebrow: 'Joladal, Chikkamagaluru',
    heading: 'Siri Homestay',
    text: 'Dusk settles over the lawn. Two villas glow against a forested ridge.',
    mediaIds: ['ext-wide-dusk'],
    basis: [
      { source: 'P16', status: 'A' },
      { source: 'W-contact', status: 'A' },
    ],
  },
  {
    id: 'morning',
    order: 2,
    eyebrow: 'Morning',
    heading: 'Five villas on 4.28 acres',
    text: 'By morning the crickets have given way to birdsong. Daylight shows gabled roofs, an open lawn and trees all around.',
    mediaIds: ['ext-wide-dusk', 'ext-wide-day'],
    basis: [
      { source: 'D', status: 'A' },
      { source: 'W-home', status: 'A' },
      { source: 'P16', status: 'A' },
    ],
  },
  {
    id: 'grounds',
    order: 3,
    eyebrow: 'The grounds',
    heading: 'Tiled roofs, stone paths, bamboo',
    text: 'Terracotta roofs, pergolas over the windows, and paths of stone set in grass. The estate also has a separate dining hall, a lawn and a pond.',
    mediaIds: ['ext-villas-day', 'ext-villa-gable', 'ext-door-path'],
    link: { label: 'The estate', href: '/estate' },
    basis: [
      { source: 'P16', status: 'A' },
      { source: 'D', status: 'A' },
    ],
  },
  {
    id: 'night-path',
    order: 4,
    eyebrow: 'After dark',
    heading: 'The path at night',
    text: 'Walk the stone path between the villas, past bamboo and lamplight, into the courtyard. At night you go to bed to the sound of crickets.',
    mediaIds: ['ext-path-night', 'ext-courtyard-dusk', 'ext-courtyard-night'],
    link: { label: 'Walk through', href: '/explore' },
    basis: [
      { source: 'P16', status: 'A' },
      { source: 'W-home', status: 'A' },
    ],
  },
  {
    id: 'choose-a-door',
    order: 5,
    eyebrow: 'Stay',
    heading: 'Choose a door',
    text: 'Three rooms we have photographed, each entered through a doorway. There are five villas in all, and we assign yours when we confirm your stay.',
    mediaIds: [
      'ext-door-path',
      'timber-bed',
      'ext-entrance',
      'garden-bed',
      'ext-path-night',
      'white-bed',
    ],
    link: { label: 'Stay', href: '/stay' },
    basis: [
      { source: 'P16', status: 'A' },
      { source: 'D', status: 'A' },
    ],
  },
  {
    id: 'lawn',
    order: 6,
    eyebrow: 'The lawn',
    heading: 'Out on the lawn',
    text: 'A volleyball net, parasols with tables, and stepping stones across the grass. After dark the lawn is lit by flood lamps.',
    mediaIds: ['lawn-day', 'lawn-night'],
    link: { label: 'Food and days', href: '/experiences' },
    basis: [{ source: 'P26', status: 'A' }],
  },
  {
    id: 'table',
    order: 7,
    eyebrow: 'Food',
    heading: 'At the table',
    text: 'The estate has its own kitchen and a separate dining hall. Ask us about Malnad home food, vegetarian and non-vegetarian, when you enquire.',
    mediaIds: ['dining'],
    link: { label: 'Food and days', href: '/experiences' },
    basis: [
      { source: 'D', status: 'A' },
      { source: 'W-act', status: 'B' },
      { source: 'P16', status: 'A' },
    ],
  },
  {
    id: 'finding-us',
    order: 8,
    eyebrow: 'Finding us',
    heading: 'At Joladal Circle, on Mallanduru Road',
    text: 'From IG Road, turn at Mallanduru Circle and follow Mallanduru Road to Joladal Circle. Bhadra Wildlife Sanctuary is about a 30-minute drive away.',
    mediaIds: [],
    link: { label: 'Finding us', href: '/location' },
    basis: [
      { source: 'W-map', status: 'A' },
      { source: 'W-home', status: 'A' },
    ],
  },
  {
    id: 'enquire',
    order: 9,
    eyebrow: 'Enquire',
    heading: 'Tell us your dates',
    text: 'Send us your dates, the number of villas and the number of people. We check our calendar and reply with availability and the tariff.',
    mediaIds: ['ext-villa-dusk'],
    link: { label: site.enquire.label, href: site.enquire.href },
    basis: [{ source: 'D', status: 'A' }],
  },
];

export function getHomeScene(id: HomeSceneId): HomeScene | undefined {
  return homeScenes.find((scene) => scene.id === id);
}

export type ExploreStopId =
  'arrival' | 'lawn' | 'villas' | 'courtyard' | 'path' | 'doorway' | 'inside';

/** One stop of the walk-through: a heading and one or two sentences over a photograph. */
export interface ExploreStop {
  id: ExploreStopId;
  heading: string;
  text: string;
  /** Catalogue ids, main photograph first. */
  mediaIds: readonly string[];
  basis: readonly Provenance[];
}

export interface ExploreIntro {
  eyebrow: string;
  heading: string;
  lead: string;
}

export const exploreIntro: ExploreIntro = {
  eyebrow: 'Walk through',
  heading: 'Walk through the homestay',
  lead: 'Move from one photograph to the next, from the lawn at dusk to a bed by a window. This is a walk through our photographs, not a plan of the property.',
};

export const exploreStops: readonly ExploreStop[] = [
  {
    id: 'arrival',
    heading: 'Arriving at dusk',
    text: 'The lamps are on. Two gabled villas glow across the lawn, with a forested ridge behind them.',
    mediaIds: ['ext-wide-dusk'],
    basis: [{ source: 'P16', status: 'A' }],
  },
  {
    id: 'lawn',
    heading: 'The lawn',
    text: 'A volleyball net, garden parasols with tables and a line of stepping stones. Bamboo leaves hang overhead.',
    mediaIds: ['lawn-day'],
    basis: [{ source: 'P26', status: 'A' }],
  },
  {
    id: 'villas',
    heading: 'The villas',
    text: 'Closer in: tiled roofs, pergolas and young bamboo against red earth. This photograph is from 2016, and the bamboo has grown tall since.',
    mediaIds: ['ext-villas-day'],
    basis: [
      { source: 'P16', status: 'A' },
      { source: 'P26', status: 'A' },
    ],
  },
  {
    id: 'courtyard',
    heading: 'The courtyard',
    text: 'Stone paving with grass between the stones, and a villa under its terracotta roof. At dusk the lamps on the walls come on.',
    mediaIds: ['ext-villa-gable', 'ext-courtyard-dusk'],
    basis: [{ source: 'P16', status: 'A' }],
  },
  {
    id: 'path',
    heading: 'The path at night',
    text: 'A straight path of stone pavers between two villas, with bamboo on both sides. A lamp marks the entrance at the far end.',
    mediaIds: ['ext-path-night'],
    basis: [{ source: 'P16', status: 'A' }],
  },
  {
    id: 'doorway',
    heading: 'A doorway',
    text: 'A wooden door stands open at the top of dark stone steps. Through the window beside it you can see green curtains and a bed.',
    mediaIds: ['ext-entrance'],
    basis: [{ source: 'P16', status: 'A' }],
  },
  {
    id: 'inside',
    heading: 'Inside',
    text: 'A double bed with white linen beside sliding glass doors to the garden. This is the room we call the Garden Room.',
    mediaIds: ['garden-bed'],
    basis: [{ source: 'P16', status: 'A' }],
  },
];

export function getExploreStop(id: ExploreStopId): ExploreStop | undefined {
  return exploreStops.find((stop) => stop.id === id);
}
