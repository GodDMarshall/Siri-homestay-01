// Choosing which pre-built file of a photograph to load for a given drawn size.
//
// This is the same rule as `pickVariant` in src/content/media.ts (a unit test holds the two
// together). It is repeated here because importing that module into browser code would bring the
// whole photograph manifest with it; the cinema components instead receive, from the server, only
// the few variants of the photographs they show.

import type { MediaVariant } from '@/content/media.types';
import type { Point } from './geometry';

/** The part of a manifest entry a depth stage needs in the browser. */
export interface StageMedia {
  /** Width / height of the photograph. */
  aspectRatio: number;
  /** Point that must stay in view when the photograph is cropped (fractions). */
  focus: Point;
  /** WebP variants, ascending by width: the textures. */
  webp: readonly MediaVariant[];
  /** Depth maps, ascending by width. */
  depth: readonly MediaVariant[];
}

/**
 * The smallest variant at least `targetWidth` device pixels wide, otherwise the largest there is.
 * `maxWidth` caps the choice; if every variant is wider than the cap, the smallest is returned.
 */
export function chooseVariant(
  variants: readonly MediaVariant[],
  targetWidth: number,
  maxWidth: number = Number.POSITIVE_INFINITY,
): MediaVariant {
  let smallest: MediaVariant | undefined;
  let largestAllowed: MediaVariant | undefined;
  let best: MediaVariant | undefined;
  for (const variant of variants) {
    if (!smallest || variant.width < smallest.width) smallest = variant;
    if (variant.width > maxWidth) continue;
    if (!largestAllowed || variant.width > largestAllowed.width) largestAllowed = variant;
    if (variant.width >= targetWidth && (!best || variant.width < best.width)) best = variant;
  }
  const chosen = best ?? largestAllowed ?? smallest;
  if (!chosen) {
    throw new Error('chooseVariant needs at least one variant to choose from.');
  }
  return chosen;
}
