import { describe, expect, it } from 'vitest';
import {
  clamp,
  clamp01,
  cubicBezier,
  easeHouse,
  easeInCubic,
  easeInOut,
  easeInOutSine,
  easeOutCubic,
  inverseLerp,
  lerp,
  linear,
  segment,
  smoothstep,
  type Easing,
} from '@/lib/cinema/easing';

const EASINGS: [string, Easing][] = [
  ['linear', linear],
  ['easeHouse', easeHouse],
  ['easeInOut', easeInOut],
  ['easeOutCubic', easeOutCubic],
  ['easeInCubic', easeInCubic],
  ['easeInOutSine', easeInOutSine],
];

describe('easing bounds', () => {
  it.each(EASINGS)('%s starts at 0 and ends at 1', (_name, ease) => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBeCloseTo(1, 10);
  });

  it.each(EASINGS)('%s stays within 0..1 and never runs backwards', (_name, ease) => {
    let previous = 0;
    for (let step = 0; step <= 1000; step += 1) {
      const value = ease(step / 1000);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1 + 1e-9);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = value;
    }
  });

  it.each(EASINGS)('%s clamps input outside 0..1', (_name, ease) => {
    expect(ease(-0.5)).toBe(0);
    expect(ease(1.5)).toBeCloseTo(1, 10);
  });

  it('the house curve leaves quickly and settles slowly', () => {
    expect(easeHouse(0.25)).toBeGreaterThan(0.6);
    expect(easeHouse(0.5)).toBeGreaterThan(0.9);
  });
});

describe('cubicBezier', () => {
  it('reproduces a straight line', () => {
    const straight = cubicBezier(0.25, 0.25, 0.75, 0.75);
    for (const x of [0.1, 0.33, 0.5, 0.8]) expect(straight(x)).toBeCloseTo(x, 4);
  });

  it('matches the CSS keyword curves', () => {
    // Values of `ease-in-out` (0.42, 0, 0.58, 1) and `ease` (0.25, 0.1, 0.25, 1) at the midpoint.
    expect(cubicBezier(0.42, 0, 0.58, 1)(0.5)).toBeCloseTo(0.5, 4);
    expect(cubicBezier(0.25, 0.1, 0.25, 1)(0.5)).toBeCloseTo(0.8024, 3);
  });

  it('is symmetric for a symmetric curve', () => {
    const inOut = cubicBezier(0.42, 0, 0.58, 1);
    for (const x of [0.1, 0.2, 0.35]) expect(inOut(x) + inOut(1 - x)).toBeCloseTo(1, 4);
  });
});

describe('interpolation helpers', () => {
  it('clamp and clamp01', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
    expect(clamp01(-0.1)).toBe(0);
    expect(clamp01(1.1)).toBe(1);
  });

  it('lerp and inverseLerp undo each other', () => {
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(inverseLerp(10, 20, 12.5)).toBe(0.25);
    expect(inverseLerp(10, 20, 30)).toBe(1);
    expect(inverseLerp(10, 20, 0)).toBe(0);
  });

  it('inverseLerp of an empty range is a step', () => {
    expect(inverseLerp(5, 5, 4)).toBe(0);
    expect(inverseLerp(5, 5, 5)).toBe(1);
  });

  it('smoothstep is flat at both ends', () => {
    expect(smoothstep(0.2, 0.8, 0.1)).toBe(0);
    expect(smoothstep(0.2, 0.8, 0.9)).toBe(1);
    expect(smoothstep(0.2, 0.8, 0.5)).toBeCloseTo(0.5, 10);
    expect(smoothstep(0, 1, 0.01)).toBeLessThan(0.001);
  });

  it('segment maps a window of progress to 0..1', () => {
    expect(segment(0.1, 0.25, 0.75)).toBe(0);
    expect(segment(0.5, 0.25, 0.75)).toBe(0.5);
    expect(segment(0.9, 0.25, 0.75)).toBe(1);
  });
});
