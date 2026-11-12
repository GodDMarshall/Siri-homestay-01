import { describe, expect, it } from 'vitest';
import {
  PINNED,
  THROUGH,
  createSmoother,
  damp,
  elementProgress,
  smoothingFactor,
} from '@/lib/cinema/scroll';

const VIEWPORT = 800;

describe('elementProgress, pinned scene', () => {
  // A scene three viewports tall: its stage is pinned for two viewports of scrolling.
  const height = 3 * VIEWPORT;

  it('is 0 until the top of the scene reaches the top of the viewport', () => {
    expect(elementProgress(500, height, VIEWPORT, PINNED)).toBe(0);
    expect(elementProgress(0, height, VIEWPORT, PINNED)).toBe(0);
  });

  it('runs linearly while the stage is pinned', () => {
    expect(elementProgress(-400, height, VIEWPORT)).toBeCloseTo(0.25, 10);
    expect(elementProgress(-800, height, VIEWPORT)).toBeCloseTo(0.5, 10);
    expect(elementProgress(-1200, height, VIEWPORT)).toBeCloseTo(0.75, 10);
  });

  it('is 1 once the bottom of the scene reaches the bottom of the viewport', () => {
    expect(elementProgress(-1600, height, VIEWPORT)).toBe(1);
    expect(elementProgress(-5000, height, VIEWPORT)).toBe(1);
  });

  it('a scene no taller than the viewport is simply before or after', () => {
    expect(elementProgress(10, VIEWPORT, VIEWPORT)).toBe(0);
    expect(elementProgress(-10, VIEWPORT, VIEWPORT)).toBe(1);
    expect(elementProgress(-10, VIEWPORT / 2, VIEWPORT)).toBe(1);
  });
});

describe('elementProgress, configurable start and end', () => {
  it('passing through: from entering at the bottom to leaving at the top', () => {
    const height = 400;
    expect(elementProgress(VIEWPORT, height, VIEWPORT, THROUGH)).toBe(0);
    expect(elementProgress(-height, height, VIEWPORT, THROUGH)).toBe(1);
    expect(elementProgress((VIEWPORT - height) / 2, height, VIEWPORT, THROUGH)).toBeCloseTo(
      0.5,
      10,
    );
  });

  it('a custom range: top at 80 % of the viewport to bottom at 20 %', () => {
    const range = { start: 0.8, end: 0.2 };
    const height = 600;
    expect(elementProgress(0.8 * VIEWPORT, height, VIEWPORT, range)).toBe(0);
    expect(elementProgress(0.2 * VIEWPORT - height, height, VIEWPORT, range)).toBe(1);
    expect(elementProgress(0.8 * VIEWPORT - 540, height, VIEWPORT, range)).toBeCloseTo(0.5, 10);
  });

  it('is always clamped to 0..1', () => {
    for (const top of [-1e6, -1234, 0, 55, 1e6]) {
      for (const range of [PINNED, THROUGH, { start: 0.5, end: 0.5 }]) {
        const value = elementProgress(top, 1500, VIEWPORT, range);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('frame-rate independent smoothing', () => {
  it('two half steps move exactly as far as one whole step', () => {
    const tau = 90;
    const whole = damp(0, 1, 16, tau);
    const halves = damp(damp(0, 1, 8, tau), 1, 8, tau);
    expect(halves).toBeCloseTo(whole, 12);
  });

  it('reaches the same place at 30, 60 and 120 frames a second', () => {
    const run = (fps: number) => {
      let value = 0;
      const dt = 1000 / fps;
      for (let frame = 0; frame < fps; frame += 1) value = damp(value, 1, dt, 120);
      return value;
    };
    expect(run(30)).toBeCloseTo(run(60), 10);
    expect(run(120)).toBeCloseTo(run(60), 10);
  });

  it('covers 63 % of the distance in one time constant', () => {
    expect(smoothingFactor(100, 100)).toBeCloseTo(1 - Math.exp(-1), 12);
  });

  it('no time constant means no smoothing, no time means no movement', () => {
    expect(smoothingFactor(16, 0)).toBe(1);
    expect(damp(0, 1, 16, 0)).toBe(1);
    expect(smoothingFactor(0, 90)).toBe(0);
  });

  it('never overshoots, however long the step', () => {
    expect(damp(0, 1, 10_000, 90)).toBeLessThanOrEqual(1);
    expect(damp(1, 0, 10_000, 90)).toBeGreaterThanOrEqual(0);
  });
});

describe('createSmoother', () => {
  it('follows its target and reports when it has arrived', () => {
    const smoother = createSmoother(90, 0.0005);
    smoother.setTarget(1);
    let frames = 0;
    while (smoother.step(1000 / 60)) {
      frames += 1;
      expect(frames).toBeLessThan(200);
    }
    expect(smoother.value).toBe(1);
    expect(smoother.settled).toBe(true);
    // 0.0005 of the way off after about 7.6 time constants: roughly 41 frames at 60 a second.
    expect(frames).toBeGreaterThan(30);
    expect(frames).toBeLessThan(60);
  });

  it('does nothing once settled', () => {
    const smoother = createSmoother(90, 0.0005, 0.4);
    expect(smoother.step(16)).toBe(false);
    expect(smoother.value).toBe(0.4);
  });

  it('jump sets value and target at once', () => {
    const smoother = createSmoother(90);
    smoother.setTarget(1);
    smoother.jump(0.7);
    expect(smoother.value).toBe(0.7);
    expect(smoother.target).toBe(0.7);
    expect(smoother.step(16)).toBe(false);
  });
});
