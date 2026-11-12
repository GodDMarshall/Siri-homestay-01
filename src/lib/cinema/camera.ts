// Camera poses for the depth stage and the timeline of a photograph sequence. A "camera" here is
// a way of framing one still photograph: nothing in it invents a view the photograph does not hold.

import { clamp, clamp01, easeInOut, lerp } from './easing';

/**
 * How one photograph is framed at one moment.
 *
 * All values are relative to the resting frame (the photograph cover-fitted around its focus
 * point), and all are limited by the tier so that the depth map is never pushed further than it
 * can stand (docs/MOTION.md, "Limits of depth-map parallax").
 */
export interface CameraPose {
  /** Magnification of the whole frame, 1 or more. */
  zoom: number;
  /** Dolly along depth, 0 to 1: near things grow more than far things. 1 is the tier's limit. */
  push: number;
  /** Slide across the spare photograph, -1 (left edge) to 1 (right edge). */
  panX: number;
  /** Slide across the spare photograph, -1 (top edge) to 1 (bottom edge). */
  panY: number;
  /** Sideways camera offset, -1 to 1, added to the pointer or tilt. 1 is the tier's limit. */
  lookX: number;
  lookY: number;
  /** Exposure in stops: 0 is the photograph as shot, -1 half as bright, 1 twice as bright. */
  exposure: number;
  /** Darkening towards the corners, 0 to 1. */
  vignette: number;
  /** Film grain drawn into the frame, 0 to 1. */
  grain: number;
}

export const REST_POSE: Readonly<CameraPose> = {
  zoom: 1,
  push: 0,
  panX: 0,
  panY: 0,
  lookX: 0,
  lookY: 0,
  exposure: 0,
  vignette: 0,
  grain: 0,
};

const POSE_KEYS = [
  'zoom',
  'push',
  'panX',
  'panY',
  'lookX',
  'lookY',
  'exposure',
  'vignette',
  'grain',
] as const;

/**
 * A pose at a point of the timeline (`at`, 0 to 1). Properties left out keep the value of the
 * base pose. `ease: 'inOut'` eases the stretch that ends at this key; the default is linear,
 * because scroll progress is already smoothed.
 */
export interface CameraKey extends Partial<CameraPose> {
  at: number;
  ease?: 'linear' | 'inOut';
}

/** Keys in ascending order of `at`. */
export type CameraTrack = readonly CameraKey[];

function poseOf(key: CameraKey, base: Readonly<CameraPose>, out: CameraPose): CameraPose {
  for (const name of POSE_KEYS) out[name] = key[name] ?? base[name];
  return out;
}

const scratchFrom: CameraPose = { ...REST_POSE };
const scratchTo: CameraPose = { ...REST_POSE };

/**
 * The pose at `progress` on a track: before the first key it is the first key, after the last key
 * the last, and between two keys a blend of them. An empty or missing track gives the base pose.
 * Pass `out` to reuse an object in a hot path.
 */
export function sampleCamera(
  track: CameraTrack | undefined,
  progress: number,
  base: Readonly<CameraPose> = REST_POSE,
  out: CameraPose = { ...REST_POSE },
): CameraPose {
  const first = track?.[0];
  if (!track || !first) {
    for (const name of POSE_KEYS) out[name] = base[name];
    return out;
  }
  if (progress <= first.at) return poseOf(first, base, out);
  for (let index = 1; index < track.length; index += 1) {
    const to = track[index];
    const from = track[index - 1];
    if (!to || !from || progress > to.at) continue;
    const span = to.at - from.at;
    const linear = span > 0 ? clamp01((progress - from.at) / span) : 1;
    const t = to.ease === 'inOut' ? easeInOut(linear) : linear;
    const a = poseOf(from, base, scratchFrom);
    const b = poseOf(to, base, scratchTo);
    for (const name of POSE_KEYS) out[name] = lerp(a[name], b[name], t);
    return out;
  }
  const last = track[track.length - 1];
  return poseOf(last ?? first, base, out);
}

// ---------------------------------------------------------------------------------------------
// What each tier allows.

export interface StageLimits {
  /**
   * Largest parallax shift between the nearest and the farthest thing in a photograph, as a
   * share of the stage width (the photograph catalogue suggests 2.5 % on desktop, 1.5 % on phones).
   */
  shift: number;
  /** Largest extra magnification of the nearest things at `push: 1`. */
  push: number;
  /** Device pixel ratio above which the canvas is not drawn any sharper. */
  dpr: number;
  /** The canvas is never wider than this many device pixels; CSS scales it the rest of the way. */
  maxCanvasWidth: number;
  /** Widest photograph variant used as a texture. */
  maxTextureWidth: number;
  /**
   * Width of the depth texture after it has been made small, spread and blurred (see
   * depth-soften.ts), and the two radii of that treatment in its own pixels.
   */
  depthWidth: number;
  depthDilate: number;
  depthBlur: number;
  /** Samples of the depth map per pixel on the coarse walk from near to far. */
  steps: number;
  /** Halving steps that then close in on the surface. */
  refine: number;
  /** WebGL contexts allowed to be alive on one page at the same time. */
  maxContexts: number;
}

export const STAGE_LIMITS: Readonly<Record<'full' | 'lite', StageLimits>> = {
  full: {
    shift: 0.025,
    push: 0.07,
    dpr: 2,
    maxCanvasWidth: 2048,
    maxTextureWidth: 1920,
    depthWidth: 384,
    depthDilate: 1,
    depthBlur: 2,
    steps: 10,
    refine: 3,
    maxContexts: 4,
  },
  lite: {
    shift: 0.015,
    push: 0.045,
    dpr: 1.5,
    maxCanvasWidth: 1280,
    maxTextureWidth: 1080,
    depthWidth: 256,
    depthDilate: 1,
    depthBlur: 1,
    steps: 6,
    refine: 2,
    maxContexts: 2,
  },
};

/**
 * The fixed enlargement ("overscan") of a stage's photograph that leaves room for the largest
 * parallax shift on either axis. It depends only on things known when the page is rendered on the
 * server, so the still photograph can be given the same enlargement in the HTML and the canvas
 * fades in over it without a jump.
 *
 * @param strength   0 to 1, the stage's share of the tier's shift limit
 * @param focalDepth the depth (0 far to 1 near) that stays put while the camera moves
 */
export function stageOverscan(imageAspect: number, strength: number, focalDepth: number): number {
  const reach = STAGE_LIMITS.full.shift * clamp01(strength) * Math.max(focalDepth, 1 - focalDepth);
  const margin = reach * Math.max(1, imageAspect);
  return 1 / (1 - 2 * margin);
}

/** The uv margin that `stageOverscan` guarantees on each axis. */
export function stageMargin(
  imageAspect: number,
  strength: number,
  focalDepth: number,
): { x: number; y: number } {
  const reach = STAGE_LIMITS.full.shift * clamp01(strength) * Math.max(focalDepth, 1 - focalDepth);
  return { x: reach, y: reach * imageAspect };
}

// ---------------------------------------------------------------------------------------------
// Photograph sequences.

/** Evenly spaced stops for `count` photographs: 0, ..., 1 (a single photograph sits at 0). */
export function evenStops(count: number): number[] {
  if (count <= 1) return [0];
  return Array.from({ length: count }, (_, index) => index / (count - 1));
}

export interface SequenceMoment {
  /** The photograph on screen. */
  index: number;
  /** How far the next photograph has dissolved in over it, 0 to 1. */
  mix: number;
}

/**
 * Which photographs are on screen at `progress`. `stops[i]` is the progress at which photograph
 * `i` is shown alone; between two stops the dissolve takes the middle `overlap` share of the gap
 * and each photograph is held on its own for the rest.
 */
export function sequenceAt(
  stops: readonly number[],
  overlap: number,
  progress: number,
): SequenceMoment {
  const lastIndex = stops.length - 1;
  if (lastIndex <= 0) return { index: 0, mix: 0 };
  for (let index = 0; index < lastIndex; index += 1) {
    const from = stops[index] ?? 0;
    const to = stops[index + 1] ?? 1;
    if (progress >= to && index < lastIndex - 1) continue;
    const span = to - from;
    const t = span > 0 ? clamp01((progress - from) / span) : 1;
    const share = clamp(overlap, 0.05, 1);
    const linear = clamp01((t - (1 - share) / 2) / share);
    const mix = linear * linear * (3 - 2 * linear);
    // Checked on the eased value: it can round up to exactly 1 just before `linear` does.
    if (mix >= 1) return { index: Math.min(index + 1, lastIndex), mix: 0 };
    return { index, mix };
  }
  return { index: lastIndex, mix: 0 };
}

/**
 * The stretch of the timeline during which photograph `index` is visible at all: from the start
 * of the dissolve that brings it in to the end of the dissolve that takes it out. A photograph's
 * own camera track runs over this stretch.
 */
export function frameLifetime(
  stops: readonly number[],
  overlap: number,
  index: number,
): { start: number; end: number } {
  const share = clamp(overlap, 0.05, 1);
  const here = stops[index] ?? 0;
  const previous = stops[index - 1];
  const next = stops[index + 1];
  const start = previous === undefined ? 0 : previous + ((here - previous) * (1 - share)) / 2;
  const end = next === undefined ? 1 : next - ((next - here) * (1 - share)) / 2;
  return { start: Math.min(start, here), end: Math.max(end, here) };
}

/** Progress (0 to 1) of photograph `index` through its own lifetime. */
export function frameProgress(
  stops: readonly number[],
  overlap: number,
  index: number,
  progress: number,
): number {
  const { start, end } = frameLifetime(stops, overlap, index);
  return end > start ? clamp01((progress - start) / (end - start)) : 0;
}
