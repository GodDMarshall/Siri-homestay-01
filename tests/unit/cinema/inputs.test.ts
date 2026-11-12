import { describe, expect, it } from 'vitest';
import { TILT_RANGE_DEG, dampVec, normalisePointer, normaliseTilt } from '@/lib/cinema/inputs';

describe('normalisePointer', () => {
  it('maps the middle to 0 and the corners to plus or minus 1', () => {
    expect(normalisePointer(720, 450, 1440, 900)).toEqual({ x: 0, y: 0 });
    expect(normalisePointer(0, 0, 1440, 900)).toEqual({ x: -1, y: -1 });
    expect(normalisePointer(1440, 900, 1440, 900)).toEqual({ x: 1, y: 1 });
    expect(normalisePointer(1440, 0, 1440, 900)).toEqual({ x: 1, y: -1 });
  });

  it('clamps positions outside the area', () => {
    expect(normalisePointer(-200, 2000, 1440, 900)).toEqual({ x: -1, y: 1 });
  });

  it('gives the centre for an area with no size', () => {
    expect(normalisePointer(10, 10, 0, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('normaliseTilt', () => {
  const rest = { beta: 40, gamma: 0 };

  it('is 0 in the pose the phone was held in when tilt was switched on', () => {
    expect(normaliseTilt(rest, rest)).toEqual({ x: 0, y: 0 });
  });

  it('reaches plus or minus 1 at the range and clamps beyond it', () => {
    expect(normaliseTilt({ beta: 40, gamma: TILT_RANGE_DEG }, rest).x).toBe(1);
    expect(normaliseTilt({ beta: 40, gamma: -TILT_RANGE_DEG / 2 }, rest).x).toBeCloseTo(-0.5, 10);
    expect(normaliseTilt({ beta: 40 + 3 * TILT_RANGE_DEG, gamma: 0 }, rest).y).toBe(1);
  });

  it('swaps the axes when the phone is turned on its side', () => {
    const tilted = { beta: 40 + TILT_RANGE_DEG / 2, gamma: 0 };
    expect(normaliseTilt(tilted, rest, 0)).toEqual({ x: 0, y: 0.5 });
    expect(normaliseTilt(tilted, rest, 90).x).toBeCloseTo(0.5, 10);
    expect(normaliseTilt(tilted, rest, 270).x).toBeCloseTo(-0.5, 10);
    expect(normaliseTilt(tilted, rest, 180).y).toBeCloseTo(-0.5, 10);
  });

  it('takes the short way round when beta wraps at 180 degrees', () => {
    const value = normaliseTilt({ beta: -178, gamma: 0 }, { beta: 178, gamma: 0 });
    expect(value.y).toBeCloseTo(4 / TILT_RANGE_DEG, 10);
  });
});

describe('input smoothing', () => {
  it('moves towards the target without overshooting and then stops', () => {
    const current = { x: 0, y: 0 };
    const target = { x: 1, y: -0.5 };
    let frames = 0;
    let previous = 0;
    while (dampVec(current, target, 1000 / 60, 140)) {
      expect(current.x).toBeGreaterThanOrEqual(previous);
      expect(current.x).toBeLessThanOrEqual(1);
      expect(current.y).toBeGreaterThanOrEqual(-0.5);
      previous = current.x;
      frames += 1;
      expect(frames).toBeLessThan(400);
    }
    expect(current).toEqual(target);
    expect(frames).toBeGreaterThan(20);
  });

  it('is independent of the frame rate', () => {
    const run = (fps: number) => {
      const current = { x: 0, y: 0 };
      for (let frame = 0; frame < fps / 2; frame += 1) {
        dampVec(current, { x: 1, y: 1 }, 1000 / fps, 140, 0);
      }
      return current.x;
    };
    expect(run(120)).toBeCloseTo(run(60), 10);
    expect(run(30)).toBeCloseTo(run(60), 10);
  });

  it('reports rest when already at the target', () => {
    const current = { x: 0.3, y: 0.3 };
    expect(dampVec(current, { x: 0.3, y: 0.3 }, 16, 140)).toBe(false);
  });
});
