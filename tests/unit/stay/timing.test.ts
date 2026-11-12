// The arithmetic behind the pinned scene of room views: when each picture and its words are on
// screen, and which pictures may hold a drawing surface at any moment.

import { describe, expect, it } from 'vitest';

import { bedMove, viewMove } from '@/components/stay/room-scenes';
import {
  ON_SCREEN_MARGIN,
  VIEW_DISSOLVE,
  viewTimings,
  viewsOnScreen,
} from '@/components/stay/timing';
import { STAGE_LIMITS } from '@/lib/cinema/camera';
import { roomJourneys } from '@/content/rooms';
import { journeyParts } from '@/components/stay/journey';

const steps = Array.from({ length: 401 }, (_, index) => index / 400);

describe('viewTimings', () => {
  it('gives nothing for no views', () => {
    expect(viewTimings(0)).toEqual([]);
    expect(viewTimings(-1)).toEqual([]);
    expect(viewTimings(1.5)).toEqual([]);
  });

  it('keeps a single view and its words on screen from start to end', () => {
    const [only] = viewTimings(1);
    expect(only).toBeDefined();
    if (!only) return;
    expect(only.pictureFrom).toBeLessThan(0);
    expect(only.pictureIn).toBe(0);
    expect(only.wordsIn).toBe(0);
    expect(only.wordsOut).toBeGreaterThan(1);
    expect(only.covered).toBe(1);
  });

  it.each([2, 3, 4, 5])('%i views: each arrives in order and nothing overlaps wrongly', (count) => {
    const timings = viewTimings(count);
    expect(timings).toHaveLength(count);
    timings.forEach((timing, index) => {
      expect(timing.pictureFrom).toBeLessThan(timing.pictureIn);
      expect(timing.wordsFrom).toBeLessThan(timing.wordsIn);
      expect(timing.wordsIn).toBeLessThan(timing.wordsOut);
      expect(timing.wordsOut).toBeLessThan(timing.wordsGone);
      const next = timings[index + 1];
      if (!next) return;
      // The picture is covered exactly when the next one is fully in.
      expect(timing.covered).toBeCloseTo(next.pictureIn, 10);
      // Old words are gone before new words start to arrive: never two texts at once.
      expect(timing.wordsGone).toBeLessThanOrEqual(next.wordsFrom + 1e-9);
      // And they change during the dissolve of the pictures, not before or after it.
      expect(timing.wordsOut).toBeGreaterThanOrEqual(next.pictureFrom - 1e-9);
      expect(next.wordsIn).toBeLessThanOrEqual(next.pictureIn + 1e-9);
    });
  });

  it('gives every view a readable hold between dissolves', () => {
    for (const count of [1, 2, 3, 4]) {
      for (const timing of viewTimings(count)) {
        const hold = Math.min(1, timing.wordsOut) - Math.max(0, timing.wordsIn);
        expect(hold).toBeGreaterThanOrEqual((1 / count) * (1 - VIEW_DISSOLVE) - 1e-9);
      }
    }
  });
});

describe('viewsOnScreen', () => {
  it.each([1, 2, 3, 4, 5])('%i views: at least one and never more than two are needed', (count) => {
    const timings = viewTimings(count);
    for (const progress of steps) {
      const needed = viewsOnScreen(timings, progress).filter(Boolean).length;
      expect(needed, `at ${progress}`).toBeGreaterThanOrEqual(1);
      // The motion engine allows a phone two drawing surfaces at once.
      expect(needed, `at ${progress}`).toBeLessThanOrEqual(STAGE_LIMITS.lite.maxContexts);
    }
  });

  it('starts on the first view and ends on the last', () => {
    const timings = viewTimings(3);
    expect(viewsOnScreen(timings, 0)).toEqual([true, false, false]);
    expect(viewsOnScreen(timings, 1)).toEqual([false, false, true]);
  });

  it('keeps every picture that can be seen, with a margin on both sides', () => {
    const timings = viewTimings(3);
    for (const progress of steps) {
      const needed = viewsOnScreen(timings, progress);
      timings.forEach((timing, index) => {
        const visible =
          (index === 0 || progress > timing.pictureFrom) &&
          (index === timings.length - 1 || progress < timing.covered);
        if (visible) expect(needed[index], `view ${index} at ${progress}`).toBe(true);
      });
    }
    const second = timings[1];
    expect(second).toBeDefined();
    if (!second) return;
    expect(viewsOnScreen(timings, second.pictureFrom - ON_SCREEN_MARGIN / 2)[1]).toBe(true);
    expect(viewsOnScreen(timings, second.pictureFrom - ON_SCREEN_MARGIN * 2)[1]).toBe(false);
  });
});

describe('camera moves', () => {
  it.each(roomJourneys)('$slug: the hero starts from the photograph at rest', (room) => {
    const move = bedMove(room.hero);
    const [first, last] = [move.camera[0], move.camera[move.camera.length - 1]];
    expect(first).toEqual({ at: 0 });
    expect(last?.at).toBe(1);
    // Small photographs: the push stays within what MOTION.md calls walking pace.
    expect(last?.zoom ?? 1).toBeLessThanOrEqual(1.35);
    expect(last?.push ?? 0).toBeLessThanOrEqual(1);
  });

  it.each(roomJourneys)('$slug: every view has a move that stays inside the photograph', (room) => {
    const { views } = journeyParts(room);
    const timings = viewTimings(views.length);
    views.forEach((beat, index) => {
      const timing = timings[index];
      expect(timing).toBeDefined();
      if (!timing) return;
      const move = viewMove(beat.mediaId, timing);
      expect(move.camera.length).toBeGreaterThanOrEqual(2);
      let previous = -1;
      for (const key of move.camera) {
        expect(key.at).toBeGreaterThanOrEqual(0);
        expect(key.at).toBeLessThanOrEqual(1);
        expect(key.at).toBeGreaterThan(previous);
        previous = key.at;
        expect(key.zoom ?? 1).toBeGreaterThanOrEqual(1);
        expect(key.zoom ?? 1).toBeLessThanOrEqual(1.35);
        expect(Math.abs(key.panX ?? 0)).toBeLessThanOrEqual(1);
        expect(key.push ?? 0).toBeLessThanOrEqual(1);
      }
      expect(move.anchor.x).toBeGreaterThanOrEqual(0);
      expect(move.anchor.x).toBeLessThanOrEqual(1);
      expect(move.strength).toBeGreaterThan(0);
      expect(move.strength).toBeLessThanOrEqual(1);
    });
  });

  it('falls back to a gentle move for a photograph without one of its own', () => {
    const [timing] = viewTimings(1);
    expect(timing).toBeDefined();
    if (!timing) return;
    const move = viewMove('some-new-photograph', timing);
    expect(move.camera).toHaveLength(2);
    expect(bedMove('some-new-photograph').camera[0]).toEqual({ at: 0 });
  });
});
