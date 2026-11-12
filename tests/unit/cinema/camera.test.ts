import { describe, expect, it } from 'vitest';
import {
  REST_POSE,
  STAGE_LIMITS,
  evenStops,
  frameLifetime,
  frameProgress,
  sampleCamera,
  sequenceAt,
} from '@/lib/cinema/camera';

describe('sampleCamera', () => {
  it('gives the rest pose without a track', () => {
    expect(sampleCamera(undefined, 0.4)).toEqual(REST_POSE);
    expect(sampleCamera([], 0.4)).toEqual(REST_POSE);
  });

  it('holds the first key before it and the last key after it', () => {
    const track = [
      { at: 0.2, zoom: 1.1 },
      { at: 0.8, zoom: 1.5, push: 1 },
    ];
    expect(sampleCamera(track, 0).zoom).toBe(1.1);
    expect(sampleCamera(track, 1).zoom).toBe(1.5);
    expect(sampleCamera(track, 1).push).toBe(1);
  });

  it('blends between keys, leaving unnamed values at the base pose', () => {
    const track = [
      { at: 0, zoom: 1 },
      { at: 1, zoom: 1.4, push: 1, vignette: 0.4 },
    ];
    const pose = sampleCamera(track, 0.25);
    expect(pose.zoom).toBeCloseTo(1.1, 10);
    expect(pose.push).toBeCloseTo(0.25, 10);
    expect(pose.vignette).toBeCloseTo(0.1, 10);
    expect(pose.panX).toBe(0);
  });

  it('eases a stretch when asked', () => {
    const track = [
      { at: 0, zoom: 1 },
      { at: 1, zoom: 2, ease: 'inOut' as const },
    ];
    expect(sampleCamera(track, 0.5).zoom).toBeCloseTo(1.5, 10);
    expect(sampleCamera(track, 0.25).zoom).toBeLessThan(1.25);
  });

  it('writes into the object it is given', () => {
    const out = { ...REST_POSE };
    expect(sampleCamera([{ at: 0, zoom: 1.3 }], 0.5, REST_POSE, out)).toBe(out);
    expect(out.zoom).toBe(1.3);
  });
});

describe('tier limits', () => {
  it('follow the catalogue: 2.5 % of the width on desktop, 1.5 % on phones', () => {
    expect(STAGE_LIMITS.full.shift).toBe(0.025);
    expect(STAGE_LIMITS.lite.shift).toBe(0.015);
  });

  it('are gentler on the lite tier in every respect', () => {
    const { full, lite } = STAGE_LIMITS;
    expect(lite.push).toBeLessThan(full.push);
    expect(lite.dpr).toBeLessThan(full.dpr);
    expect(full.dpr).toBe(2);
    expect(lite.dpr).toBe(1.5);
    expect(lite.maxCanvasWidth).toBeLessThan(full.maxCanvasWidth);
    expect(lite.maxTextureWidth).toBeLessThan(full.maxTextureWidth);
    expect(lite.steps).toBeLessThan(full.steps);
    expect(lite.maxContexts).toBeLessThan(full.maxContexts);
  });
});

describe('photograph sequences', () => {
  it('spaces stops evenly', () => {
    expect(evenStops(1)).toEqual([0]);
    expect(evenStops(2)).toEqual([0, 1]);
    expect(evenStops(3)).toEqual([0, 0.5, 1]);
  });

  it('holds each photograph alone and dissolves in the middle of the gap', () => {
    const stops = [0, 1];
    expect(sequenceAt(stops, 0.6, 0)).toEqual({ index: 0, mix: 0 });
    expect(sequenceAt(stops, 0.6, 0.19)).toEqual({ index: 0, mix: 0 });
    expect(sequenceAt(stops, 0.6, 0.5).index).toBe(0);
    expect(sequenceAt(stops, 0.6, 0.5).mix).toBeCloseTo(0.5, 10);
    expect(sequenceAt(stops, 0.6, 0.81)).toEqual({ index: 1, mix: 0 });
    expect(sequenceAt(stops, 0.6, 1)).toEqual({ index: 1, mix: 0 });
  });

  it('the dissolve only ever moves forward as progress does', () => {
    const stops = evenStops(4);
    let previous = 0;
    for (let step = 0; step <= 600; step += 1) {
      const moment = sequenceAt(stops, 0.5, step / 600);
      const position = moment.index + moment.mix;
      expect(position).toBeGreaterThanOrEqual(previous - 1e-9);
      expect(moment.mix).toBeGreaterThanOrEqual(0);
      expect(moment.mix).toBeLessThan(1);
      previous = position;
    }
    expect(previous).toBe(3);
  });

  it('a single photograph is always itself', () => {
    expect(sequenceAt([0], 1, 0.7)).toEqual({ index: 0, mix: 0 });
  });

  it("a photograph's own time runs from the dissolve that brings it in to the one that takes it out", () => {
    const stops = [0, 0.5, 1];
    expect(frameLifetime(stops, 0.6, 0)).toEqual({ start: 0, end: 0.4 });
    const middle = frameLifetime(stops, 0.6, 1);
    expect(middle.start).toBeCloseTo(0.1, 10);
    expect(middle.end).toBeCloseTo(0.9, 10);
    expect(frameLifetime(stops, 0.6, 2).end).toBe(1);
    expect(frameProgress(stops, 0.6, 1, 0.5)).toBeCloseTo(0.5, 10);
    expect(frameProgress(stops, 0.6, 1, 0)).toBe(0);
    expect(frameProgress(stops, 0.6, 1, 1)).toBe(1);
  });
});
