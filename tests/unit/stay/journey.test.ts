// The room journeys as the Stay pages use them: every photograph resolves, every doorway has a
// measured opening to walk through, and the helpers that sort and address the journeys hold.

import { describe, expect, it } from 'vitest';

import { findMedia, getMedia, isMediaId, ogImage, DEFAULT_OG_IMAGE_ID } from '@/content/media';
import { roomJourneys, roomSlugs, villasOverview } from '@/content/rooms';
import {
  coverPosition,
  journeyNeighbours,
  journeyParts,
  journeyPhotoId,
  roomEnquiryHref,
  roomHref,
  stepNumber,
  toPercent,
} from '@/components/stay/journey';

describe('photographs of the journeys', () => {
  it.each(roomJourneys)('$slug: every photograph it names is in the manifest', (room) => {
    const ids = [
      room.hero,
      room.doorway.mediaId,
      ...room.gallery,
      ...room.bathroom.mediaIds,
      ...room.sequence.map((beat) => beat.mediaId),
      ...room.features.flatMap((feature) => feature.mediaIds),
    ];
    for (const id of ids) {
      expect(isMediaId(id), `${id} is in the manifest`).toBe(true);
      expect(journeyPhotoId(id)).toBe(id);
    }
  });

  it('refuses an id the manifest does not hold', () => {
    expect(() => journeyPhotoId('not-a-photograph')).toThrow(/not in the manifest/);
  });

  it.each(roomJourneys)(
    '$slug: the doorway has a measured opening inside the photograph',
    (room) => {
      const door = getMedia(journeyPhotoId(room.doorway.mediaId));
      const opening = door.regions?.[room.doorway.region];
      expect(opening, 'a DoorLink without a region is only an ordinary link').toBeDefined();
      if (!opening) return;
      expect(opening.w).toBeGreaterThan(0);
      expect(opening.h).toBeGreaterThan(0);
      expect(opening.x).toBeGreaterThanOrEqual(0);
      expect(opening.y).toBeGreaterThanOrEqual(0);
      expect(opening.x + opening.w).toBeLessThanOrEqual(1);
      expect(opening.y + opening.h).toBeLessThanOrEqual(1);
    },
  );

  it.each(roomJourneys)('$slug: the hero is the bed photograph and has a social image', (room) => {
    const hero = getMedia(journeyPhotoId(room.hero));
    expect(hero.tags).toContain('bedroom');
    expect(hero.source).toBe('site-2016');
    // pageMetadata({ imageId: room.hero }) must not fall back to the site default.
    expect(ogImage(room.hero)).not.toEqual(ogImage(DEFAULT_OG_IMAGE_ID));
    expect(room.gallery[0]).toBe(room.hero);
  });

  it('shows no phone photograph in a journey (they are never full-bleed)', () => {
    for (const room of roomJourneys) {
      for (const id of [room.hero, room.doorway.mediaId, ...room.gallery]) {
        expect(findMedia(id)?.source, id).toBe('site-2016');
      }
    }
  });

  it('every photograph the overview cites for a feature exists', () => {
    for (const feature of villasOverview.photographed.features) {
      expect(feature.mediaIds.length).toBeGreaterThan(0);
      for (const id of feature.mediaIds) expect(isMediaId(id), id).toBe(true);
    }
  });
});

describe('journeyParts', () => {
  it.each(roomJourneys)('$slug: finds the door and the bed, and loses no step', (room) => {
    const parts = journeyParts(room);
    expect(parts.door?.mediaId).toBe(room.doorway.mediaId);
    expect(parts.bed?.mediaId).toBe(room.hero);
    const sorted = [parts.door, parts.bed, ...parts.views, parts.bathroom].filter(
      (beat) => beat !== undefined,
    );
    expect(sorted).toHaveLength(room.sequence.length);
    expect(new Set(sorted.map((beat) => beat.id)).size).toBe(room.sequence.length);
  });

  it('keeps the other views in the order of the content', () => {
    const timber = roomJourneys.find((room) => room.slug === 'timber-room');
    expect(timber).toBeDefined();
    if (!timber) return;
    expect(journeyParts(timber).views.map((beat) => beat.id)).toEqual([
      'other-side',
      'window',
      'wardrobe',
    ]);
    expect(journeyParts(timber).bathroom?.mediaId).toBe('bath-beige');
  });

  it('copes with a journey that has no bathroom photograph', () => {
    const garden = roomJourneys.find((room) => room.slug === 'garden-room');
    expect(garden).toBeDefined();
    if (!garden) return;
    expect(garden.bathroom.mediaIds).toEqual([]);
    const parts = journeyParts(garden);
    expect(parts.bathroom).toBeUndefined();
    expect(parts.views.map((beat) => beat.id)).toEqual(['looking-out']);
  });

  it('never presents a view of the room that belongs to a bathroom of uncertain place', () => {
    const white = roomJourneys.find((room) => room.slug === 'white-room');
    expect(white).toBeDefined();
    if (!white) return;
    const parts = journeyParts(white);
    expect(parts.views.map((beat) => beat.mediaId)).toEqual(['white-dresser']);
    expect(parts.bathroom?.mediaId).toBe('bath-grey');
  });
});

describe('addresses and neighbours', () => {
  it('addresses each journey and its enquiry', () => {
    for (const slug of roomSlugs) {
      expect(roomHref(slug)).toBe(`/stay/${slug}`);
      expect(roomEnquiryHref(slug)).toBe(`/enquire?room=${slug}`);
    }
  });

  it('goes round the three journeys', () => {
    expect(journeyNeighbours('timber-room').previous.slug).toBe('white-room');
    expect(journeyNeighbours('timber-room').next.slug).toBe('garden-room');
    expect(journeyNeighbours('white-room').next.slug).toBe('timber-room');
    for (const slug of roomSlugs) {
      const { previous, next } = journeyNeighbours(slug);
      expect(previous.slug).not.toBe(slug);
      expect(next.slug).not.toBe(slug);
      expect(previous.slug).not.toBe(next.slug);
    }
  });

  it('numbers steps with two digits', () => {
    expect(stepNumber(0)).toBe('01');
    expect(stepNumber(9)).toBe('10');
  });
});

describe('coverPosition', () => {
  const landscape = 1.5;

  it('centres a subject when the frame has the photograph’s own shape', () => {
    expect(coverPosition({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, landscape, landscape)).toEqual({
      x: 0.5,
      y: 0.5,
    });
  });

  it('slides a landscape photograph sideways in a portrait frame, and only sideways', () => {
    const position = coverPosition({ x: 0.45, y: 0.1, w: 0.1, h: 0.2 }, landscape, 4 / 5);
    expect(position.x).toBeCloseTo(0.5, 5);
    expect(position.y).toBe(0.5);
  });

  it('stops at the edge of the photograph', () => {
    const left = coverPosition({ x: 0, y: 0.3, w: 0.1, h: 0.3 }, landscape, 4 / 5);
    const right = coverPosition({ x: 0.9, y: 0.3, w: 0.1, h: 0.3 }, landscape, 4 / 5);
    expect(left.x).toBe(0);
    expect(right.x).toBe(1);
  });

  it.each(roomJourneys)(
    '$slug: the whole door opening shows in the 4:5 frame of its card',
    (room) => {
      const door = getMedia(journeyPhotoId(room.doorway.mediaId));
      const opening = door.regions?.[room.doorway.region];
      expect(opening).toBeDefined();
      if (!opening) return;
      const frame = 4 / 5;
      const position = coverPosition(opening, door.aspectRatio, frame, { x: 0.38, y: 0.5 });
      // The share of the photograph's width the frame shows, and where that window starts.
      const visible = frame / door.aspectRatio;
      const start = position.x * (1 - visible);
      expect(opening.x).toBeGreaterThanOrEqual(start - 1e-9);
      expect(opening.x + opening.w).toBeLessThanOrEqual(start + visible + 1e-9);
    },
  );

  it('writes fractions as percentages with one decimal', () => {
    expect(toPercent(0)).toBe('0%');
    expect(toPercent(0.0417)).toBe('4.2%');
    expect(toPercent(1)).toBe('100%');
  });
});
