// Proves that the written content keeps to docs/source/PROPERTY_FACTS.md: every fact has
// a source and a publishable status, nothing unverified slips into a sentence, and every
// photograph named in the content exists in the manifest.

import { describe, expect, it } from 'vitest';

import * as confirmModule from '@/content/confirm';
import * as experiencesModule from '@/content/experiences';
import * as factsModule from '@/content/facts';
import * as homeModule from '@/content/home';
import * as locationModule from '@/content/location';
import { allMedia, findMedia } from '@/content/media';
import * as policiesModule from '@/content/policies';
import * as roomsModule from '@/content/rooms';
import { site } from '@/content/site';

const { confirmItems } = confirmModule;
const { experienceSections } = experiencesModule;
const {
  FACT_STATUSES,
  SOURCE_CODES,
  estateAtAGlance,
  estateFactGroups,
  estateFacts,
  getEstateFact,
  settingStatements,
  sourceLabels,
  statusLabels,
} = factsModule;
const { exploreStops, homeScenes } = homeModule;
const { address, directions, mapsLink, nearbyPlaces, roadSketch } = locationModule;
const { beforeYouBook, privacyNotice } = policiesModule;
const {
  extraInteriorViews,
  getRoomJourney,
  isRoomSlug,
  photographyNote,
  roomJourneys,
  roomSlugs,
  villasOverview,
} = roomsModule;

const EXPECTED_SOURCES = [
  'D',
  'P26',
  'P16',
  'W-home',
  'W-contact',
  'W-act',
  'W-pkg',
  'W-attr',
  'W-map',
];
const EXPECTED_STATUSES = ['A', 'B'];

/** Rendered on public pages. */
const publicModules: Record<string, unknown> = {
  facts: factsModule,
  rooms: roomsModule,
  experiences: experiencesModule,
  location: locationModule,
  policies: policiesModule,
  home: homeModule,
};

/** Rendered only in the owner's dashboard. */
const dashboardModules: Record<string, unknown> = {
  confirm: confirmModule,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Visitor = (value: unknown, path: string, key: string | null) => void;

/** Depth-first walk. Array entries are visited under the key of the array itself. */
function walk(value: unknown, path: string, visit: Visitor, key: string | null = null): void {
  visit(value, path, key);
  if (Array.isArray(value)) {
    value.forEach((entry, index) => walk(entry, `${path}[${index}]`, visit, key));
    return;
  }
  if (isRecord(value)) {
    for (const [childKey, child] of Object.entries(value)) {
      walk(child, `${path}.${childKey}`, visit, childKey);
    }
  }
}

interface FoundString {
  path: string;
  key: string | null;
  text: string;
}

function collectStrings(modules: Record<string, unknown>): FoundString[] {
  const found: FoundString[] = [];
  walk(modules, 'content', (value, path, key) => {
    if (typeof value === 'string') found.push({ path, key, text: value });
  });
  return found;
}

const publicStrings = collectStrings(publicModules);
const dashboardStrings = collectStrings(dashboardModules);

function matches(strings: FoundString[], pattern: RegExp): string[] {
  return strings
    .filter(({ text }) => pattern.test(text))
    .map(({ path, text }) => `${path}: ${text}`);
}

/**
 * Sentence ends, not counting the full stop after a single capital letter
 * ("K.R. Hills") or one inside a number ("4.28").
 */
function countSentences(text: string): number {
  return (text.match(/(?<!\b[A-Z])[.?](?=\s|$)/g) ?? []).length;
}

const MEDIA_KEYS = new Set(['mediaId', 'mediaIds', 'hero', 'gallery']);

function collectMediaIds(modules: Record<string, unknown>): Map<string, string[]> {
  const ids = new Map<string, string[]>();
  walk(modules, 'content', (value, path, key) => {
    if (typeof value !== 'string' || key === null || !MEDIA_KEYS.has(key)) return;
    ids.set(value, [...(ids.get(value) ?? []), path]);
  });
  return ids;
}

describe('provenance', () => {
  it('uses exactly the source codes and statuses of the facts file', () => {
    expect([...SOURCE_CODES]).toEqual(EXPECTED_SOURCES);
    expect([...FACT_STATUSES]).toEqual(EXPECTED_STATUSES);
    expect(Object.keys(sourceLabels).sort()).toEqual([...EXPECTED_SOURCES].sort());
    expect(Object.keys(statusLabels).sort()).toEqual(EXPECTED_STATUSES);
  });

  it('gives every status a value of A or B and pairs it with a known source', () => {
    const problems: string[] = [];
    let checked = 0;
    walk(publicModules, 'content', (value, path) => {
      if (!isRecord(value)) return;
      const hasStatus = 'status' in value;
      const hasSource = 'source' in value;
      if (!hasStatus && !hasSource) return;
      checked += 1;
      if (!hasStatus || !EXPECTED_STATUSES.includes(String(value.status))) {
        problems.push(`${path}: status is ${String(value.status)}`);
      }
      if (!hasSource || !EXPECTED_SOURCES.includes(String(value.source))) {
        problems.push(`${path}: source is ${String(value.source)}`);
      }
      if ('alsoIn' in value) {
        const alsoIn = Array.isArray(value.alsoIn) ? value.alsoIn : [value.alsoIn];
        for (const code of alsoIn) {
          if (!EXPECTED_SOURCES.includes(String(code))) {
            problems.push(`${path}: alsoIn has ${String(code)}`);
          }
        }
      }
    });
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThan(100);
  });

  it('puts a source and a status on every public fact', () => {
    const factLists: Record<string, readonly unknown[]> = {
      estateFacts,
      estateAtAGlance,
      settingStatements,
      'villasOverview.statements': villasOverview.statements,
      'villasOverview.photographed.features': villasOverview.photographed.features,
      roomJourneys,
      'roomJourneys.features': roomJourneys.flatMap((room) => room.features),
      extraInteriorViews,
      'experienceSections.items': experienceSections.flatMap((section) => section.items),
      'nearbyPlaces.places': nearbyPlaces.places,
      'location blocks': [address, roadSketch, directions],
      'homeScenes.basis': homeScenes.flatMap((scene) => scene.basis),
      'exploreStops.basis': exploreStops.flatMap((stop) => stop.basis),
    };

    for (const [name, list] of Object.entries(factLists)) {
      expect(list.length, name).toBeGreaterThan(0);
      for (const entry of list) {
        expect(isRecord(entry), name).toBe(true);
        if (!isRecord(entry)) continue;
        expect(EXPECTED_SOURCES, `${name}: ${JSON.stringify(entry)}`).toContain(entry.source);
        expect(EXPECTED_STATUSES, `${name}: ${JSON.stringify(entry)}`).toContain(entry.status);
      }
    }

    for (const scene of homeScenes) expect(scene.basis.length, scene.id).toBeGreaterThan(0);
    for (const stop of exploreStops) expect(stop.basis.length, stop.id).toBeGreaterThan(0);
  });

  it('words every status B item as something to ask about', () => {
    const items = experienceSections.flatMap((section) => section.items);
    const statusB = items.filter((item) => item.status === 'B');
    expect(statusB.length).toBeGreaterThan(0);
    for (const item of statusB) {
      expect(item.text, item.id).toMatch(/\bask us\b/i);
    }

    expect(nearbyPlaces.places.some((place) => place.status === 'B')).toBe(true);
    expect(nearbyPlaces.intro).toMatch(/\bask us\b/i);

    for (const scene of homeScenes) {
      if (scene.basis.some((entry) => entry.status === 'B')) {
        expect(scene.text, scene.id).toMatch(/\bask us\b/i);
      }
    }
  });

  it('keeps the estate facts and the setting statements at status A', () => {
    for (const fact of estateFacts) expect(fact.status, fact.id).toBe('A');
    for (const statement of settingStatements) expect(statement.status, statement.id).toBe('A');
  });

  it('publishes volleyball as status A and the other activities as status B', () => {
    const items = experienceSections.flatMap((section) => section.items);
    const statusOf = (id: string) => items.find((item) => item.id === id)?.status;
    expect(statusOf('volleyball')).toBe('A');
    expect(statusOf('power-backup')).toBe('A');
    expect(statusOf('parking')).toBe('A');
    expect(statusOf('staff')).toBe('A');
    for (const id of [
      'malnad-food',
      'breakfast',
      'campfire',
      'barbecue',
      'cricket',
      'cycling',
      'indoor-games',
      'estate-walk',
      'playground',
      'tv',
    ]) {
      expect(statusOf(id), id).toBe('B');
    }
  });
});

describe('forbidden words and patterns', () => {
  const everywhere: [string, RegExp][] = [
    ['exclamation mark', /!/],
    ['em or en dash', /[\u2014\u2013]/],
    ['rupee amount', /\u20b9|\bRs\b|\bINR\b|rupee/i],
    ['luxury', /luxur/i],
    ['nestled', /nestled/i],
    ['hidden gem', /hidden gem/i],
    ['unforgettable', /unforgettable/i],
    ['world-class', /world[- ]class/i],
    ['paradise', /paradise/i],
    ['escape', /\bescapes?\b/i],
    ['unfinished text', /\bTODO\b|\bTBD\b|lorem ipsum|placeholder/i],
  ];

  const publicOnly: [string, RegExp][] = [
    ['kilometres', /\bkms?\b|kilomet/i],
    ['distance in miles', /\b\d+\s*miles?\b/i],
    ['bed size', /\bking\b|\bqueen\b/i],
    ['air conditioning', /air[- ]?condition|\bA\/?C\b/],
    ['room service', /room service/i],
    ['time of day', /\b\d{1,2}(:\d{2})?\s?(am|pm)\b|\bnoon\b/i],
    ['guest capacity', /\bsleeps\b|\b(up to|maximum of)\s+\d+\s+(guests|people)/i],
    ['reviews or awards', /\baward|\breviews?\b|\brated\b|\b\d(\.\d)?\s*stars?\b/i],
    ['status C activity', /fishing|pick[- ]?up/i],
    ['third-party listing', /makemytrip|airbnb|almosafer|homestay advisor|expedia/i],
    ['client name', /dilip/i],
    ['"today" on dated photographs', /\btoday\b/i],
    ['lawn size', /1,?000\s*sq/i],
  ];

  it.each(everywhere)('has no %s anywhere in the content', (_name, pattern) => {
    expect(matches([...publicStrings, ...dashboardStrings], pattern)).toEqual([]);
  });

  it.each(publicOnly)('has no %s in public content', (_name, pattern) => {
    expect(matches(publicStrings, pattern)).toEqual([]);
  });

  it('mentions Wi-Fi and hot water only in the list of things to ask about', () => {
    const allowed = 'content.rooms.villasOverview.askWhenYouEnquire.';
    const outside = publicStrings.filter(
      ({ path, text }) =>
        /wi-?fi|wireless|internet|hot water/i.test(text) && !path.startsWith(allowed),
    );
    expect(outside.map(({ path, text }) => `${path}: ${text}`)).toEqual([]);

    const inside = publicStrings.filter(({ path }) => path.startsWith(allowed));
    expect(inside.some(({ text }) => /wi-fi/i.test(text))).toBe(true);
  });

  it('gives one travel time only: about a 30-minute drive', () => {
    const durations = publicStrings.filter(({ text }) =>
      /\b\d+[\s-]*(minutes?|mins?|hours?|hrs?)\b/i.test(text),
    );
    expect(durations.length).toBeGreaterThan(0);
    for (const { path, text } of durations) {
      expect(text, path).toMatch(/about a 30-minute drive/i);
      expect(text.match(/\b\d+[\s-]*(minutes?|mins?|hours?|hrs?)\b/gi), path).toHaveLength(1);
    }
  });

  it('gives heights only for Mullayanagiri and Kemmangundi', () => {
    const heights = publicStrings.flatMap(({ text }) => text.match(/\b[\d,]+\s?m\b/g) ?? []);
    expect(heights.length).toBeGreaterThan(0);
    for (const height of heights) expect(['1,930 m', '1,434 m']).toContain(height);
  });

  it('gives an area in square feet only for the pond', () => {
    const areas = publicStrings.filter(({ text }) => /sq\.?\s*ft/i.test(text));
    expect(areas.length).toBeGreaterThan(0);
    for (const { path, text } of areas) expect(text, path).toContain('15,000 sq ft');
  });

  it('states no prices in the dashboard list either', () => {
    expect(matches(dashboardStrings, /\b\d[\d,]*\s*(per|\/)\s*(day|night|person)/i)).toEqual([]);
  });
});

describe('estate facts', () => {
  it('holds the ten facts the client gave', () => {
    expect(estateFacts.map((fact) => fact.id).sort()).toEqual(
      [
        'alienated-land',
        'dining-hall',
        'kitchen',
        'lawn',
        'licence',
        'pond',
        'power-backup',
        'staff-quarters',
        'total-area',
        'villas',
      ].sort(),
    );
    expect(getEstateFact('total-area')?.value).toBe('4.28 acres');
    expect(getEstateFact('alienated-land')?.value).toBe('1.12 acres');
    expect(getEstateFact('alienated-land')?.note).toMatch(/agricultural to non-agricultural/);
    expect(getEstateFact('villas')?.value).toBe('Five');
    expect(getEstateFact('pond')?.value).toBe('About 15,000 sq ft');
    expect(getEstateFact('power-backup')?.value).toBe('7.5 kW generator and 4 kW UPS');
  });

  it('writes each note as one sentence', () => {
    for (const fact of estateFacts) expect(countSentences(fact.note), fact.id).toBe(1);
  });

  it('shows no photograph of the pond and no size for the lawn', () => {
    const pond = getEstateFact('pond');
    expect(pond?.mediaIds).toBeUndefined();
    const lawn = getEstateFact('lawn');
    expect(`${lawn?.value} ${lawn?.note}`).not.toMatch(/\d/);
  });

  it('places every fact in exactly one group and every glance cell on real facts', () => {
    const grouped = estateFactGroups.flatMap((group) => group.factIds);
    expect([...grouped].sort()).toEqual(estateFacts.map((fact) => fact.id).sort());
    for (const cell of estateAtAGlance) {
      expect(cell.factIds.length, cell.id).toBeGreaterThan(0);
      for (const id of cell.factIds) expect(getEstateFact(id), id).toBeDefined();
    }
  });

  it('carries the setting statements from the home page', () => {
    expect(settingStatements.map((statement) => statement.id)).toEqual(
      expect.arrayContaining(['plantation', 'western-ghats', 'sounds', 'family']),
    );
    for (const statement of settingStatements) expect(statement.source).toBe('W-home');
  });
});

describe('room journeys', () => {
  it('has exactly the three slugs, in order', () => {
    expect([...roomSlugs]).toEqual(['timber-room', 'garden-room', 'white-room']);
    expect(roomJourneys.map((room) => room.slug)).toEqual([...roomSlugs]);
    expect(roomJourneys.map((room) => room.title)).toEqual([
      'The Timber Room',
      'The Garden Room',
      'The White Room',
    ]);
  });

  it('finds a journey by slug and rejects anything else', () => {
    for (const slug of roomSlugs) {
      expect(getRoomJourney(slug)?.slug).toBe(slug);
      expect(isRoomSlug(slug)).toBe(true);
    }
    expect(getRoomJourney('villa-3')).toBeUndefined();
    expect(isRoomSlug('villa-3')).toBe(false);
  });

  it('sets the hero and the doorway photograph of each room', () => {
    const expected: Record<string, { hero: string; doorway: string }> = {
      'timber-room': { hero: 'timber-bed', doorway: 'ext-door-path' },
      'garden-room': { hero: 'garden-bed', doorway: 'ext-entrance' },
      'white-room': { hero: 'white-bed', doorway: 'ext-path-night' },
    };
    for (const room of roomJourneys) {
      expect(room.hero, room.slug).toBe(expected[room.slug]?.hero);
      expect(room.doorway.mediaId, room.slug).toBe(expected[room.slug]?.doorway);
      expect(room.doorway.region, room.slug).toBe('door');
      expect(room.doorway.caption.length, room.slug).toBeGreaterThan(0);
      expect(room.doorway.note.length, room.slug).toBeGreaterThan(0);
    }
  });

  it('finds the door region of every doorway photograph in the manifest', () => {
    for (const room of roomJourneys) {
      const door = findMedia(room.doorway.mediaId)?.regions?.[room.doorway.region];
      expect(door, `${room.slug}: ${room.doorway.mediaId}`).toBeDefined();
    }
  });

  it('starts each walk at the doorway and reaches the bed', () => {
    for (const room of roomJourneys) {
      expect(room.sequence[0]?.mediaId, room.slug).toBe(room.doorway.mediaId);
      expect(
        room.sequence.map((beat) => beat.mediaId),
        room.slug,
      ).toContain(room.hero);
      expect(room.gallery[0], room.slug).toBe(room.hero);
      for (const beat of room.sequence) {
        const sentences = countSentences(beat.text);
        expect(sentences, `${room.slug}/${beat.id}`).toBeGreaterThanOrEqual(1);
        expect(sentences, `${room.slug}/${beat.id}`).toBeLessThanOrEqual(2);
      }
      const summary = countSentences(room.summary);
      expect(summary, room.slug).toBeGreaterThanOrEqual(2);
      expect(summary, room.slug).toBeLessThanOrEqual(3);
      expect(countSentences(room.kicker), room.slug).toBe(1);
    }
  });

  it('groups the photographs as the facts file does', () => {
    expect(getRoomJourney('timber-room')?.gallery).toEqual([
      'timber-bed',
      'timber-bed-side',
      'timber-window',
      'timber-wardrobe',
      'bath-beige',
    ]);
    expect(getRoomJourney('garden-room')?.gallery).toEqual([
      'garden-bed',
      'ext-entrance',
      'garden-door-view',
    ]);
    expect(getRoomJourney('white-room')?.gallery).toEqual([
      'white-bed',
      'white-dresser',
      'bath-grey',
      'bath-slate',
    ]);
    for (const room of roomJourneys)
      expect(room.gallery, room.slug).not.toContain('rose-door-view');
    expect(extraInteriorViews.map((view) => view.mediaId)).toEqual(['rose-door-view']);
  });

  it('copies the verification of each room from the facts file', () => {
    expect(getRoomJourney('timber-room')?.verification.confidence).toBe('sure');
    expect(getRoomJourney('garden-room')?.verification.confidence).toBe('likely');
    expect(getRoomJourney('white-room')?.verification.confidence).toBe('partly');
    for (const room of roomJourneys) {
      expect(room.verification.note.length, room.slug).toBeGreaterThan(0);
    }
  });

  it('says plainly that the White Room bathrooms are not matched to a villa', () => {
    const bathroom = getRoomJourney('white-room')?.bathroom;
    expect(bathroom?.mediaIds).toEqual(['bath-grey', 'bath-slate']);
    expect(bathroom?.note).toMatch(/bathrooms at the homestay/);
    expect(bathroom?.note).toMatch(/confirming which villa/);
    expect(getRoomJourney('garden-room')?.bathroom.mediaIds).toEqual([]);
    expect(getRoomJourney('garden-room')?.bathroom.note).toBeDefined();
  });

  it('claims a doorway as the door of a room only where the facts file supports it', () => {
    expect(getRoomJourney('garden-room')?.doorway.match).toBe('likely');
    expect(getRoomJourney('timber-room')?.doorway.match).toBe('unconfirmed');
    expect(getRoomJourney('white-room')?.doorway.match).toBe('unconfirmed');
  });

  it('backs every visible feature with at least one photograph', () => {
    const features = [
      ...villasOverview.photographed.features,
      ...roomJourneys.flatMap((room) => room.features),
    ];
    for (const feature of features) {
      expect(feature.mediaIds.length, feature.label).toBeGreaterThan(0);
      expect(feature.source, feature.label).toBe('P16');
    }
  });

  it('lists the unconfirmed things to ask about, and dates the photographs', () => {
    expect(villasOverview.askWhenYouEnquire.items.map((item) => item.id)).toEqual([
      'guests-per-villa',
      'bed-arrangements',
      'tariff',
      'times',
      'hot-water',
      'wifi',
    ]);
    expect(villasOverview.statements[0]?.text).toMatch(/five villas/);
    expect(photographyNote).toMatch(/2016/);
    expect(photographyNote).toMatch(/grown/);
  });
});

describe('photograph ids', () => {
  const ids = collectMediaIds({ ...publicModules, ...dashboardModules });

  it('collects the ids the content refers to', () => {
    expect(ids.size).toBeGreaterThanOrEqual(20);
    for (const id of ['timber-bed', 'ext-entrance', 'ext-path-night', 'lawn-day', 'dining']) {
      expect(ids.has(id), id).toBe(true);
    }
  });

  it('finds every referenced photograph in the manifest', () => {
    const missing = [...ids.entries()]
      .filter(([id]) => !findMedia(id))
      .map(([id, paths]) => `${id} (${paths[0]})`);
    expect(missing).toEqual([]);
  });
});

describe('experiences', () => {
  it('has the four sections in page order', () => {
    expect(experienceSections.map((section) => section.id)).toEqual([
      'food',
      'on-the-property',
      'lawn-evenings',
      'comforts',
    ]);
  });

  it('shows volleyball with the lawn photographs', () => {
    const items = experienceSections.flatMap((section) => section.items);
    expect(items.find((item) => item.id === 'volleyball')?.mediaIds).toEqual([
      'lawn-day',
      'lawn-night',
    ]);
    expect(items.find((item) => item.id === 'dining-room')?.mediaIds).toEqual(['dining']);
  });

  it('uses unique ids', () => {
    const idsInOrder = experienceSections.flatMap((section) =>
      section.items.map((item) => item.id),
    );
    expect(new Set(idsInOrder).size).toBe(idsInOrder.length);
  });
});

describe('location', () => {
  it('reads the address and the maps link from site.ts', () => {
    expect(address.lines).toEqual(site.address.lines);
    expect(mapsLink.href).toBe(site.mapsSearchUrl);
    expect(mapsLink.note).toMatch(/no map pin/);
  });

  it('keeps every node of the road sketch inside the 0 to 100 box', () => {
    expect(roadSketch.viewBox).toEqual({ width: 100, height: 100 });
    for (const node of roadSketch.nodes) {
      expect(node.x, node.id).toBeGreaterThanOrEqual(0);
      expect(node.x, node.id).toBeLessThanOrEqual(100);
      expect(node.y, node.id).toBeGreaterThanOrEqual(0);
      expect(node.y, node.id).toBeLessThanOrEqual(100);
    }
    const nodeIds = roadSketch.nodes.map((node) => node.id);
    expect(new Set(nodeIds).size).toBe(nodeIds.length);
  });

  it('draws roads only between known nodes, and reaches every node', () => {
    const nodeIds = new Set<string>(roadSketch.nodes.map((node) => node.id));
    const onARoad = new Set<string>();
    for (const road of roadSketch.roads) {
      expect(road.nodeIds.length, road.id).toBeGreaterThanOrEqual(2);
      for (const id of road.nodeIds) {
        expect(nodeIds.has(id), `${road.id}: ${id}`).toBe(true);
        onARoad.add(id);
      }
    }
    const offRoad = [...nodeIds].filter((id) => !onARoad.has(id));
    expect(offRoad).toEqual(['ksrtc-bus-stand']);
  });

  it('reproduces the layout of the location graphic', () => {
    const at = (id: string) => roadSketch.nodes.find((node) => node.id === id);
    const homestay = at('homestay');
    const joladal = at('joladal-circle');
    const mallanduru = at('mallanduru-circle');
    const busStand = at('ksrtc-bus-stand');
    expect(homestay && joladal && mallanduru && busStand).toBeTruthy();
    if (!homestay || !joladal || !mallanduru || !busStand) return;

    // Mallanduru Road is level, with the homestay on it just beyond Joladal Circle.
    expect(homestay.y).toBe(joladal.y);
    expect(joladal.y).toBe(mallanduru.y);
    expect(homestay.x).toBeLessThan(joladal.x);
    expect(joladal.x).toBeLessThan(mallanduru.x);
    expect(at('bhadra-end')?.x).toBeLessThan(homestay.x);

    // IG Road runs straight through Mallanduru Circle.
    for (const id of ['dattapeeta-end', 'kaduru-fork', 'bengaluru-fork', 'mudigere-end']) {
      expect(at(id)?.x, id).toBe(mallanduru.x);
    }
    expect(at('dattapeeta-end')?.y).toBeLessThan(mallanduru.y);
    expect(at('mudigere-end')?.y).toBeGreaterThan(mallanduru.y);
    expect(busStand.y).toBeGreaterThan(mallanduru.y);
    expect(at('thoranamavu-end')?.y).toBeGreaterThan(joladal.y);

    const labels = roadSketch.nodes.map((node) => node.label).filter(Boolean);
    expect(labels).toEqual(
      expect.arrayContaining([
        'Siri Homestay',
        'Joladal Circle',
        'Mallanduru Circle',
        'KSRTC bus stand',
        'Towards Bhadra Wildlife Sanctuary',
        'Towards Thoranamavu',
        'Towards Dattapeeta',
        'Towards Kaduru',
        'Towards Bengaluru',
        'Towards Mudigere',
      ]),
    );
    expect(roadSketch.roads.map((road) => road.name)).toEqual(
      expect.arrayContaining(['Mallanduru Road', 'IG Road']),
    );
  });

  it('gives directions in words and names the five nearby places', () => {
    expect(directions.steps.length).toBeGreaterThanOrEqual(3);
    expect(nearbyPlaces.places.map((place) => place.id)).toEqual([
      'mullayanagiri',
      'datta-peeta',
      'bhadra-wildlife-sanctuary',
      'kemmangundi',
      'kallathigiri-falls',
    ]);
    for (const place of nearbyPlaces.places) {
      const sentences = countSentences(place.description);
      expect(sentences, place.id).toBeGreaterThanOrEqual(1);
      expect(sentences, place.id).toBeLessThanOrEqual(2);
    }
    const bhadra = nearbyPlaces.places.find((place) => place.id === 'bhadra-wildlife-sanctuary');
    expect(bhadra?.description).toMatch(/about a 30-minute drive/);
    expect(bhadra?.status).toBe('A');
  });
});

describe('homepage storyboard and walk-through', () => {
  it('has the nine scenes in storyboard order', () => {
    expect(homeScenes.map((scene) => scene.id)).toEqual([
      'arrival',
      'morning',
      'grounds',
      'night-path',
      'choose-a-door',
      'lawn',
      'table',
      'finding-us',
      'enquire',
    ]);
    expect(homeScenes.map((scene) => scene.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('carries the line about five villas on 4.28 acres in scene 2', () => {
    const morning = homeScenes[1];
    expect(`${morning?.heading} ${morning?.text}`).toMatch(/five villas on 4\.28 acres/i);
  });

  it('gives every scene an eyebrow, a heading and one or two sentences', () => {
    for (const scene of homeScenes) {
      expect(scene.eyebrow.length, scene.id).toBeGreaterThan(0);
      expect(scene.heading.length, scene.id).toBeGreaterThan(0);
      const sentences = countSentences(scene.text);
      expect(sentences, scene.id).toBeGreaterThanOrEqual(1);
      expect(sentences, scene.id).toBeLessThanOrEqual(2);
    }
  });

  it('uses the photographs the storyboard names', () => {
    const mediaOf = (id: string) => homeScenes.find((scene) => scene.id === id)?.mediaIds;
    expect(mediaOf('arrival')).toEqual(['ext-wide-dusk']);
    expect(mediaOf('morning')).toContain('ext-wide-day');
    expect(mediaOf('grounds')).toEqual(['ext-villas-day', 'ext-villa-gable', 'ext-door-path']);
    expect(mediaOf('night-path')).toEqual([
      'ext-path-night',
      'ext-courtyard-dusk',
      'ext-courtyard-night',
    ]);
    expect(mediaOf('lawn')).toEqual(['lawn-day', 'lawn-night']);
    expect(mediaOf('table')).toEqual(['dining']);
    const doors = roomJourneys.flatMap((room) => [room.doorway.mediaId, room.hero]);
    expect(mediaOf('choose-a-door')).toEqual(doors);
  });

  it('links scenes only to pages that exist', () => {
    const known = new Set<string>([...site.nav.map((item) => item.href), site.enquire.href]);
    for (const scene of homeScenes) {
      if (scene.link) expect(known.has(scene.link.href), scene.id).toBe(true);
    }
  });

  it('has a walk-through stop for each named photograph', () => {
    expect(exploreStops.map((stop) => [stop.id, [...stop.mediaIds]])).toEqual([
      ['arrival', ['ext-wide-dusk']],
      ['lawn', ['lawn-day']],
      ['villas', ['ext-villas-day']],
      ['courtyard', ['ext-villa-gable', 'ext-courtyard-dusk']],
      ['path', ['ext-path-night']],
      ['doorway', ['ext-entrance']],
      ['inside', ['garden-bed']],
    ]);
    for (const stop of exploreStops) {
      const sentences = countSentences(stop.text);
      expect(sentences, stop.id).toBeGreaterThanOrEqual(1);
      expect(sentences, stop.id).toBeLessThanOrEqual(2);
    }
  });
});

describe('privacy notice and booking notes', () => {
  it('covers what is collected, why, who sees it, technical data, payments and deletion', () => {
    expect(privacyNotice.sections.map((section) => section.id)).toEqual([
      'what-we-collect',
      'why',
      'who-sees-it',
      'technical',
      'payments',
      'your-choices',
    ]);
    const collected = privacyNotice.sections[0]?.items?.map((item) => item.label) ?? [];
    expect(collected.join(' | ')).toMatch(/name.*phone.*email.*dates.*guests.*message/i);
    const email = privacyNotice.sections[0]?.items?.find((item) => /email/i.test(item.label));
    expect(email?.optional).toBe(true);
  });

  it('describes the hash, the cookies and the absence of payments', () => {
    const text = privacyNotice.sections.flatMap((section) => section.paragraphs).join(' ');
    expect(text).toMatch(/one-way hash of your IP address/);
    expect(text).toMatch(/address itself is never stored/);
    expect(text).toMatch(/no advertising cookies and no analytics cookies/);
    expect(text).toMatch(/one sign-in cookie/);
    expect(text).toMatch(/No payment details are collected/);
    expect(text).toMatch(/correct or delete/);
  });

  it('claims no legal certification', () => {
    const strings = collectStrings({ policies: policiesModule });
    expect(matches(strings, /GDPR|DPDP|\bISO\b|certif|complian/i)).toEqual([]);
  });

  it('takes the contact details for requests from site.ts', () => {
    expect(privacyNotice.contact.phones).toEqual(site.contact.phones);
    expect(privacyNotice.contact.email).toBe(site.contact.email);
    expect(privacyNotice.lastReviewed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('lists the four things the homestay confirms in its reply', () => {
    expect(beforeYouBook.map((item) => item.id)).toEqual([
      'availability',
      'tariff',
      'times',
      'house-rules',
    ]);
  });
});

describe('confirmation list for the dashboard', () => {
  it('follows the ten points of the facts file, then the extra notes', () => {
    expect(confirmItems.map((item) => item.number)).toEqual(
      confirmItems.map((_item, index) => index + 1),
    );
    const fromList = confirmItems.filter((item) => item.origin === 'confirm-list');
    expect(fromList.map((item) => item.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(fromList.map((item) => item.id)).toEqual([
      'photographs-to-villas',
      'guests-tariff-times',
      'contact-details',
      'lawn-size',
      'activities-and-wifi',
      'house-rules',
      'licence-number',
      'photographs-needed',
      'people-in-photographs',
      'map-pin',
    ]);
  });

  it('asks about every photograph the manifest marks as showing a person', () => {
    const asked = confirmItems.find((item) => item.id === 'people-in-photographs')?.mediaIds ?? [];
    expect(asked).toEqual(expect.arrayContaining(['ext-courtyard-dusk', 'timber-bed']));
    const marked = allMedia.filter((item) => item.peopleVisible).map((item) => item.id);
    expect(marked.filter((id) => !asked.includes(id))).toEqual([]);
  });

  it('gives every item a question, a reason and an interim behaviour', () => {
    const ids = confirmItems.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of confirmItems) {
      expect(item.question, item.id).toMatch(/\?$/);
      expect(item.whyItMatters.length, item.id).toBeGreaterThan(0);
      expect(item.meanwhile.length, item.id).toBeGreaterThan(0);
    }
  });
});
