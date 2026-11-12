import { describe, expect, it } from 'vitest';
import { getMedia } from '@/content/media';
import { stageMargin, stageOverscan } from '@/lib/cinema/camera';
import {
  cameraWindow,
  coverRect,
  intersectRect,
  parseObjectPosition,
  restFraming,
  windowTransform,
} from '@/lib/cinema/geometry';

describe('coverRect', () => {
  const box = { x: 10, y: 20, width: 400, height: 400 };

  it('overflows sideways for a wide photograph and follows the focus point', () => {
    expect(coverRect(box, 2, { x: 0.5, y: 0.5 })).toEqual({
      x: -190,
      y: 20,
      width: 800,
      height: 400,
    });
    expect(coverRect(box, 2, { x: 0, y: 0.5 }).x).toBe(10);
    expect(coverRect(box, 2, { x: 1, y: 0.5 }).x).toBe(-390);
  });

  it('overflows up and down for a tall photograph', () => {
    expect(coverRect(box, 0.5, { x: 0.5, y: 0.25 })).toEqual({
      x: 10,
      y: -80,
      width: 400,
      height: 800,
    });
  });

  it('is the box itself when the shapes match', () => {
    expect(coverRect(box, 1)).toEqual(box);
  });
});

describe('intersectRect', () => {
  it('overlaps, and collapses to nothing when apart', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    expect(intersectRect({ x: 50, y: 50, width: 100, height: 100 }, a)).toEqual({
      x: 50,
      y: 50,
      width: 50,
      height: 50,
    });
    const apart = intersectRect({ x: 300, y: 0, width: 50, height: 50 }, a);
    expect(apart.width).toBe(0);
    expect(apart.x).toBe(100);
  });
});

describe('parseObjectPosition', () => {
  it('reads percentages and pixels', () => {
    expect(parseObjectPosition('19% 48%', -200, 0)).toEqual({ x: 0.19, y: 0.48 });
    expect(parseObjectPosition('-50px 0px', -200, 0)).toEqual({ x: 0.25, y: 0.5 });
    expect(parseObjectPosition('', 0, 0)).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe('stage framing', () => {
  const shapes = [16 / 9, 1.5, 4 / 3, 1, 390 / 844, 21 / 9];
  const ids = ['ext-wide-dusk', 'ext-path-night', 'ext-entrance', 'bath-grey', 'lawn-day'] as const;

  it('the resting frame leaves room for the largest parallax shift at every screen shape', () => {
    for (const id of ids) {
      const item = getMedia(id);
      const margin = stageMargin(item.aspectRatio, 1, 0.5);
      const overscan = stageOverscan(item.aspectRatio, 1, 0.5);
      for (const shape of shapes) {
        const { window, origin } = restFraming(
          shape,
          item.aspectRatio,
          item.focus,
          margin,
          overscan,
        );
        expect(window.u).toBeGreaterThanOrEqual(margin.x - 1e-9);
        expect(window.v).toBeGreaterThanOrEqual(margin.y - 1e-9);
        expect(window.u + window.width).toBeLessThanOrEqual(1 - margin.x + 1e-9);
        expect(window.v + window.height).toBeLessThanOrEqual(1 - margin.y + 1e-9);
        // The visible part has the proportions of the screen.
        expect((window.width * item.aspectRatio) / window.height).toBeCloseTo(shape, 6);
        expect(origin.x).toBeGreaterThanOrEqual(0);
        expect(origin.x).toBeLessThanOrEqual(1);
        expect(origin.y).toBeGreaterThanOrEqual(0);
        expect(origin.y).toBeLessThanOrEqual(1);
      }
    }
  });

  it('uses exactly the overscan that was written into the HTML', () => {
    const item = getMedia('ext-wide-dusk');
    const overscan = stageOverscan(item.aspectRatio, 1, 0.5);
    for (const shape of shapes) {
      const framing = restFraming(
        shape,
        item.aspectRatio,
        item.focus,
        stageMargin(item.aspectRatio, 1, 0.5),
        overscan,
      );
      expect(framing.overscan).toBeCloseTo(overscan, 12);
    }
    // 2.5 % shift, half each way, on a 3:2 photograph: just under 4 % enlargement.
    expect(overscan).toBeGreaterThan(1.03);
    expect(overscan).toBeLessThan(1.045);
    expect(stageOverscan(item.aspectRatio, 0, 0.5)).toBe(1);
  });

  it('at rest the still photograph needs only scale(overscan) to match the canvas', () => {
    const item = getMedia('ext-path-night');
    const margin = stageMargin(item.aspectRatio, 1, 0.5);
    const framing = restFraming(
      1.6,
      item.aspectRatio,
      item.focus,
      margin,
      stageOverscan(item.aspectRatio, 1, 0.5),
    );
    const transform = windowTransform(framing, framing.window);
    expect(transform.scale).toBeCloseTo(framing.overscan, 9);
    expect(transform.xPercent).toBeCloseTo(0, 9);
    expect(transform.yPercent).toBeCloseTo(0, 9);
  });

  it('zooming and panning never leave the photograph', () => {
    const item = getMedia('ext-path-night');
    const margin = stageMargin(item.aspectRatio, 1, 0.5);
    for (const shape of shapes) {
      const { window: rest } = restFraming(
        shape,
        item.aspectRatio,
        item.focus,
        margin,
        stageOverscan(item.aspectRatio, 1, 0.5),
      );
      for (const zoom of [1, 1.2, 1.8, 3]) {
        for (const pan of [-1, -0.4, 0, 0.7, 1]) {
          const window = cameraWindow(
            rest,
            zoom,
            { x: pan, y: -pan },
            { x: 0.53, y: 0.45 },
            margin,
          );
          expect(window.width).toBeCloseTo(rest.width / zoom, 9);
          expect(window.u).toBeGreaterThanOrEqual(margin.x - 1e-9);
          expect(window.u + window.width).toBeLessThanOrEqual(1 - margin.x + 1e-9);
          expect(window.v).toBeGreaterThanOrEqual(margin.y - 1e-9);
          expect(window.v + window.height).toBeLessThanOrEqual(1 - margin.y + 1e-9);
        }
      }
    }
  });

  it('a zoom keeps its anchor point where it was on screen', () => {
    const rest = { u: 0.1, v: 0.1, width: 0.8, height: 0.8 };
    const anchor = { x: 0.5, y: 0.3 };
    const window = cameraWindow(rest, 2, { x: 0, y: 0 }, anchor, { x: 0, y: 0 });
    expect((anchor.x - window.u) / window.width).toBeCloseTo((anchor.x - rest.u) / rest.width, 9);
    expect((anchor.y - window.v) / window.height).toBeCloseTo((anchor.y - rest.v) / rest.height, 9);
  });

  it('a full pan reaches the edge of the allowed area', () => {
    const rest = { u: 0.2, v: 0.2, width: 0.6, height: 0.6 };
    const margin = { x: 0.01, y: 0.02 };
    const right = cameraWindow(rest, 1.5, { x: 1, y: 0 }, { x: 0.5, y: 0.5 }, margin);
    expect(right.u + right.width).toBeCloseTo(1 - margin.x, 9);
    const up = cameraWindow(rest, 1.5, { x: 0, y: -1 }, { x: 0.5, y: 0.5 }, margin);
    expect(up.v).toBeCloseTo(margin.y, 9);
  });
});
