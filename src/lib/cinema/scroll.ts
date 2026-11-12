// Scroll-progress maths. Nothing here touches the DOM: callers pass in what they measured.

import { clamp01 } from './easing';

/**
 * The stretch of scrolling over which an element's progress runs from 0 to 1, given as two lines
 * across the viewport (0 = top edge, 1 = bottom edge):
 *
 *  - progress is 0 when the element's **top** edge is on the `start` line;
 *  - progress is 1 when the element's **bottom** edge is on the `end` line.
 */
export interface ProgressRange {
  start: number;
  end: number;
}

/**
 * A pinned scene: starts when its top reaches the top of the viewport and ends when its bottom
 * reaches the bottom of the viewport, which is exactly while its sticky stage is pinned.
 */
export const PINNED: ProgressRange = { start: 0, end: 1 };

/** Passing through: starts as the element enters at the bottom, ends as it leaves at the top. */
export const THROUGH: ProgressRange = { start: 1, end: 0 };

/**
 * Progress (0 to 1, clamped) of an element through the viewport.
 *
 * @param top      the element's top edge relative to the viewport top (getBoundingClientRect().top)
 * @param height   the element's height
 * @param viewport the viewport height in the same units
 */
export function elementProgress(
  top: number,
  height: number,
  viewport: number,
  range: ProgressRange = PINNED,
): number {
  const startLine = range.start * viewport;
  const endLine = range.end * viewport;
  // Distance the page scrolls between the two moments.
  const distance = height + startLine - endLine;
  const travelled = startLine - top;
  if (!(distance > 0)) {
    // The element is too short for the range to exist (a scene no taller than its stage): it is
    // simply "before" or "after".
    return travelled >= 0 ? 1 : 0;
  }
  return clamp01(travelled / distance);
}

/**
 * The share of the remaining distance to cover in a step of `dtMs`, for exponential smoothing with
 * time constant `tauMs`. Frame-rate independent: two 8 ms steps move exactly as far as one 16 ms
 * step. A zero or negative time constant means no smoothing.
 */
export function smoothingFactor(dtMs: number, tauMs: number): number {
  if (!(tauMs > 0)) return 1;
  if (!(dtMs > 0)) return 0;
  return 1 - Math.exp(-dtMs / tauMs);
}

/** Moves `current` towards `target` by one smoothing step. */
export function damp(current: number, target: number, dtMs: number, tauMs: number): number {
  return current + (target - current) * smoothingFactor(dtMs, tauMs);
}

export interface Smoother {
  /** The smoothed value. */
  readonly value: number;
  readonly target: number;
  /** True once the value has reached the target (within `epsilon`). */
  readonly settled: boolean;
  setTarget(target: number): void;
  /** Advances by `dtMs`; returns true while the value is still moving. */
  step(dtMs: number): boolean;
  /** Sets value and target at once, with no easing. */
  jump(value: number): void;
}

/**
 * A value that follows its target with exponential smoothing and reports when it has arrived, so
 * the caller can stop asking for animation frames.
 */
export function createSmoother(tauMs: number, epsilon = 0.0005, initial = 0): Smoother {
  let value = initial;
  let target = initial;
  return {
    get value() {
      return value;
    },
    get target() {
      return target;
    },
    get settled() {
      return value === target;
    },
    setTarget(next) {
      target = next;
    },
    step(dtMs) {
      if (value === target) return false;
      value = damp(value, target, dtMs, tauMs);
      if (Math.abs(target - value) <= epsilon) value = target;
      return value !== target;
    },
    jump(next) {
      value = next;
      target = next;
    },
  };
}
