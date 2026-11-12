// Hand-written facts about every photograph on the site, in the order of
// docs/source/PHOTO_CATALOG.md. `npm run media:build` reads this file, builds the
// web images under public/media and writes src/content/media.generated.ts.
// Components import src/content/media.ts, never this file.
//
// Rules kept here:
//  - `alt` says only what can be seen, in one sentence under 160 characters.
//  - Every caption ends with the year of the photograph, so a 2016 view is never
//    read as the property today (the bamboo and the lawn have grown since).
//    Components show the caption as it is and do not add the year again.
//  - Exactly one of the tags `day`, `dusk`, `night` on every photograph.
//  - Regions were measured on the originals with an outline drawn over the
//    photograph. Doorways and the window are seen at an angle, so their true
//    shape is a slanted quadrilateral: each rectangle is fitted through the middle
//    of the slanted edges. Beds are the box around frame, mattress and headboard.
//  - `peopleVisible` marks any photograph in which a person, or part of one, can
//    be made out at full size. Each needs the client's consent or a retouch.
import type { MediaMeta } from './media.types';

/** The only tags a photograph may carry. */
export const MEDIA_TAGS = [
  'exterior',
  'interior',
  'bedroom',
  'bathroom',
  'dining',
  'lawn',
  'courtyard',
  'path',
  'entrance',
  'parking',
  'bamboo',
  'detail',
  'day',
  'dusk',
  'night',
] as const;

export type MediaTag = (typeof MEDIA_TAGS)[number];

export interface PhotoMeta extends MediaMeta {
  tags: MediaTag[];
}

/** Photographs that also get a 1200 x 630 social-share image. The first is the site default. */
export const OG_IMAGE_IDS = ['ext-wide-dusk', 'timber-bed', 'garden-bed', 'white-bed'] as const;

export const mediaMeta: PhotoMeta[] = [
  // Exterior and grounds
  {
    id: 'ext-wide-dusk',
    file: 'site-2016/siri-hs-4260.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'Two white gabled villas with tiled roofs, lit by wall lamps at dusk, seen across an open lawn with a wooded ridge behind and a violet sky.',
    caption: 'Two villas across the lawn at dusk, 2016',
    tags: ['exterior', 'lawn', 'dusk'],
    focus: { x: 0.45, y: 0.47 },
    allowUpscale: true,
  },
  {
    id: 'ext-wide-day',
    file: 'site-2016/siri-hs-4189.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'Two white gabled villas with terracotta roofs and a third roof between them, seen in daylight across a dry lawn with forest behind.',
    caption: 'The villas across the dry-season lawn, 2016',
    tags: ['exterior', 'lawn', 'day'],
    focus: { x: 0.54, y: 0.46 },
    allowUpscale: true,
    // A person stands beside a parked car at the far left edge, about 10 pixels wide.
    peopleVisible: true,
  },
  {
    id: 'ext-villas-day',
    file: 'site-2016/siri-hs-4194.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'Villas with terracotta roofs and white pergolas beside dry grass, with young bamboo along the walls, red earth and a wooded slope behind.',
    caption: 'Villas, pergolas and young bamboo, 2016',
    tags: ['exterior', 'lawn', 'bamboo', 'day'],
    focus: { x: 0.62, y: 0.47 },
    allowUpscale: true,
  },
  {
    id: 'ext-villa-gable',
    file: 'site-2016/siri-hs-4177.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A white villa with a terracotta tile roof and a satellite dish beside a courtyard of stone pavers set in grass, with a tree trunk in the foreground.',
    caption: 'A villa beside the stone-and-grass courtyard, 2016',
    tags: ['exterior', 'courtyard', 'day'],
    focus: { x: 0.62, y: 0.5 },
  },
  {
    id: 'ext-door-path',
    file: 'site-2016/siri-hs-4197.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A villa with its wooden door open beside a large window and young bamboo, and a path of stone pavers set in grass leading to another villa.',
    caption: 'An open door and the paver path, 2016',
    tags: ['exterior', 'entrance', 'path', 'bamboo', 'day'],
    focus: { x: 0.27, y: 0.5 },
    regions: {
      door: { x: 0.0682, y: 0.3415, w: 0.0927, h: 0.307 },
    },
    allowUpscale: true,
  },
  {
    id: 'ext-entrance',
    file: 'site-2016/siri-hs-4201.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'An open wooden door shows a desk with two kettles and a wardrobe inside, next to a picture window with green curtains and bamboo leaves in front.',
    caption: 'A villa doorway and picture window, 2016',
    tags: ['exterior', 'entrance', 'bamboo', 'day'],
    focus: { x: 0.19, y: 0.48 },
    regions: {
      door: { x: 0.0334, y: 0.1591, w: 0.1944, h: 0.6418 },
      window: { x: 0.4132, y: 0.2647, w: 0.247, h: 0.4449 },
    },
    allowUpscale: true,
  },
  {
    id: 'ext-courtyard-dusk',
    file: 'site-2016/siri-hs-4250.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A stone-paved courtyard at dusk between three white villas with their wall lamps lit, and two people standing in a far doorway.',
    caption: 'The courtyard at dusk, 2016',
    tags: ['exterior', 'courtyard', 'dusk'],
    focus: { x: 0.46, y: 0.5 },
    allowUpscale: true,
    // Two people stand in the doorway of the far villa.
    peopleVisible: true,
  },
  {
    id: 'ext-courtyard-night',
    file: 'site-2016/siri-hs-4271.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A courtyard of stone pavers set in grass at night, with wall lamps lighting the white gable of a villa and potted plants along its wall.',
    caption: 'The courtyard at night, 2016',
    tags: ['exterior', 'courtyard', 'night'],
    focus: { x: 0.64, y: 0.5 },
  },
  {
    id: 'ext-path-night',
    file: 'site-2016/siri-hs-4265.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A path of stone pavers runs between two villas with pergolas and bamboo to a third villa with a bright lamp above its lit entrance, at night.',
    caption: 'The path between the villas at night, 2016',
    tags: ['exterior', 'path', 'bamboo', 'night'],
    focus: { x: 0.535, y: 0.48 },
    regions: {
      // The glazed entrance of the far villa, above its steps.
      door: { x: 0.5174, y: 0.4622, w: 0.0389, h: 0.0818 },
    },
    allowUpscale: true,
  },
  {
    id: 'ext-villa-dusk',
    file: 'site-2016/siri-hs-4266.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A single villa with its lights on at dusk, with a pergola, young bamboo and stepping stones in front and an orange glow on the horizon.',
    caption: 'A villa at dusk, 2016',
    tags: ['exterior', 'bamboo', 'dusk'],
    focus: { x: 0.47, y: 0.48 },
  },
  {
    id: 'lawn-day',
    file: 'client-2026/lawn-day.jpg',
    source: 'client-2026',
    year: 2026,
    alt: 'A green lawn with a volleyball net, three white garden parasols with tables, two plastic chairs, a line of stepping stones and bamboo leaves overhead.',
    caption: 'The lawn and volleyball net, 2026',
    tags: ['exterior', 'lawn', 'bamboo', 'day'],
    focus: { x: 0.52, y: 0.45 },
  },
  {
    id: 'lawn-night',
    file: 'client-2026/lawn-night.jpg',
    source: 'client-2026',
    year: 2026,
    alt: 'The lawn at night under two bright flood lamps, with a volleyball net, garden parasols and a dog curled up on a round concrete slab.',
    caption: 'The lawn under flood lamps, 2026',
    tags: ['exterior', 'lawn', 'night'],
    focus: { x: 0.45, y: 0.45 },
  },
  {
    id: 'lawn-parasol',
    file: 'client-2026/lawn-parasol.jpg',
    source: 'client-2026',
    year: 2026,
    alt: 'A white parasol over a round table beside a small tree on the lawn, with a row of potted plants along a paved court and the corner of a villa.',
    caption: 'A parasol table beside the parking court, 2026',
    tags: ['exterior', 'lawn', 'parking', 'day'],
    focus: { x: 0.32, y: 0.45 },
  },
  {
    id: 'bamboo-night',
    file: 'client-2026/bamboo-villa-night.jpg',
    source: 'client-2026',
    year: 2026,
    alt: 'Tall golden bamboo stems under a canopy of green leaves, lit at night in front of the white-framed windows of a villa.',
    caption: 'Tall bamboo in front of a villa at night, 2026',
    tags: ['exterior', 'bamboo', 'night'],
    focus: { x: 0.5, y: 0.5 },
  },
  {
    id: 'water-window',
    file: 'client-2026/villa-window-water.jpg',
    source: 'client-2026',
    year: 2026,
    alt: "A villa's picture window above a blue-painted water trough, with thick bamboo stems in front and a bed visible through the glass.",
    caption: 'A picture window above its water trough, 2026',
    tags: ['exterior', 'bamboo', 'detail', 'day'],
    focus: { x: 0.56, y: 0.55 },
  },
  {
    id: 'parking-a',
    file: 'client-2026/parking-villa.jpg',
    source: 'client-2026',
    year: 2026,
    alt: 'A wide court of interlocking paving blocks beside a white villa with a hipped tile roof and a satellite dish, with trees on the slope behind.',
    caption: 'The paved parking court beside a villa, 2026',
    tags: ['exterior', 'parking', 'day'],
    focus: { x: 0.62, y: 0.42 },
  },
  {
    id: 'parking-b',
    file: 'client-2026/parking-villas.jpg',
    source: 'client-2026',
    year: 2026,
    alt: 'A paved court edged with potted plants, with a hip-roofed villa on the left and a gabled villa behind a tree and a parasol on the right.',
    caption: 'The parking court and two villas, 2026',
    tags: ['exterior', 'parking', 'day'],
    focus: { x: 0.5, y: 0.42 },
  },

  // Interiors
  {
    id: 'timber-bed',
    file: 'site-2016/siri-hs-4135.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A double bed with a dark wood headboard, white linen and a magenta throw under a timber-panelled ceiling, with floral curtains at two large windows.',
    caption: 'Double bed under a timber ceiling, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.36, y: 0.62 },
    regions: {
      bed: { x: 0, y: 0.5367, w: 0.6269, h: 0.4633 },
    },
    allowUpscale: true,
    // A person carrying a basket is visible, small, through the far window.
    peopleVisible: true,
  },
  {
    id: 'timber-bed-side',
    file: 'site-2016/siri-hs-a.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A double bed with white pillows and a plum throw beside a wide window with floral curtains that looks onto a paved courtyard and another villa.',
    caption: 'The bed beside a window onto the courtyard, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.47, y: 0.6 },
  },
  {
    id: 'timber-window',
    file: 'site-2016/siri-hs-4142.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'The view from a bed to a wide picture window facing trees, with a floral curtain, a dark wood wardrobe and desk, a doorway and a timber ceiling.',
    caption: 'The picture window seen from the bed, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.35, y: 0.52 },
  },
  {
    id: 'timber-wardrobe',
    file: 'site-2016/siri-hs-4145.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A dark wood wardrobe and dressing table with a mirror, beside an open door to a bathroom with beige tiles and a white basin.',
    caption: 'Wardrobe, dressing table and bathroom door, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.56, y: 0.5 },
    // The photographer's forearm and camera show in the bathroom mirror, about 50 pixels wide.
    peopleVisible: true,
  },
  {
    id: 'bath-beige',
    file: 'site-2016/siri-hs-4148.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A bathroom with beige stone-look wall tiles, a shower, a mirror, a round white basin on a dark granite shelf and a window on the left.',
    caption: 'Bathroom with beige tiles and a granite basin shelf, 2016',
    tags: ['interior', 'bathroom', 'day'],
    focus: { x: 0.55, y: 0.5 },
    // The top of the photographer's head shows in the lower left corner of the mirror.
    peopleVisible: true,
  },
  {
    id: 'garden-bed',
    file: 'site-2016/siri-hs-4205.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A double bed with white linen on a low dark wood frame beside floor-to-ceiling glass doors with a green curtain, a sofa chair and a glossy white floor.',
    caption: 'Double bed beside glass doors to the garden, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.46, y: 0.62 },
    regions: {
      bed: { x: 0.2566, y: 0.4982, w: 0.4149, h: 0.4177 },
    },
    allowUpscale: true,
  },
  {
    id: 'garden-door-view',
    file: 'site-2016/siri-hs-5.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'From inside a room with green curtains and a wall-mounted television, an open door looks onto stone pavers set in grass and the next villa.',
    caption: 'Looking out of an open door to the courtyard, 2016',
    tags: ['interior', 'bedroom', 'entrance', 'day'],
    focus: { x: 0.74, y: 0.48 },
    regions: {
      // The opening runs off the right-hand edge of the photograph.
      door: { x: 0.7177, y: 0.01, w: 0.2823, h: 0.9138 },
    },
  },
  {
    id: 'white-bed',
    file: 'site-2016/siri-hs-4209.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A double bed with white linen and a dark wood headboard in a white room with a wardrobe, a red-framed mirror, a sofa chair and a panelled door.',
    caption: 'Double bed in a white room, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.36, y: 0.62 },
    regions: {
      bed: { x: 0.0923, y: 0.4688, w: 0.5295, h: 0.5312 },
    },
    allowUpscale: true,
  },
  {
    id: 'white-dresser',
    file: 'site-2016/siri-hs-4224.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A white panelled door, a dressing table with a red-framed mirror, a dark wood wardrobe, a sofa chair and the corner of a bed with white linen.',
    caption: 'Dressing table, wardrobe and sofa chair, 2016',
    tags: ['interior', 'bedroom', 'day'],
    focus: { x: 0.4, y: 0.5 },
  },
  {
    id: 'bath-grey',
    file: 'site-2016/siri-hs-4214.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A tall bathroom with dark grey wall tiles, a wall-hung toilet, a round white basin under a mirror and a large window.',
    caption: 'Bathroom with grey tiles, 2016',
    tags: ['interior', 'bathroom', 'day'],
    focus: { x: 0.42, y: 0.5 },
  },
  {
    id: 'bath-slate',
    file: 'site-2016/siri-hs-4245.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A tall bathroom with blue-grey slate-pattern wall tiles, a wall-hung toilet, a round white basin under a mirror and a large window.',
    caption: 'Bathroom with slate-pattern tiles, 2016',
    tags: ['interior', 'bathroom', 'day'],
    focus: { x: 0.42, y: 0.6 },
  },
  {
    id: 'rose-door-view',
    file: 'site-2016/siri-hs-6.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'From inside a room with a timber ceiling, rose curtains and a wall-mounted television, large windows and an open door look out to trees.',
    caption: 'Windows and an open door on two sides of a room, 2016',
    tags: ['interior', 'bedroom', 'entrance', 'day'],
    focus: { x: 0.62, y: 0.5 },
    regions: {
      // The opening runs off the right-hand edge of the photograph.
      door: { x: 0.8405, y: 0.1483, w: 0.1595, h: 0.7191 },
    },
  },
  {
    id: 'dining',
    file: 'site-2016/siri-hs-4170.jpg',
    source: 'site-2016',
    year: 2016,
    alt: 'A dining room with a six-seat wooden table, a glass-fronted crockery cabinet, a refrigerator, a wash basin and a timber-panelled ceiling.',
    caption: 'Six-seat dining table, 2016',
    tags: ['interior', 'dining', 'day'],
    focus: { x: 0.5, y: 0.58 },
    // A bare foot and a hand of someone in the next room show past the wall on the left.
    peopleVisible: true,
  },
];
