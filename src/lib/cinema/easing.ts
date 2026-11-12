// Easing and interpolation helpers shared by the scroll scenes, the depth stage and the doorway
// transition. Everything is a pure function of its arguments.

/** The one easing curve of the site (docs/ARCHITECTURE.md, section 10), as a CSS value. */
export const HOUSE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Where `value` sits between `from` and `to`, clamped to 0..1. A zero-length range gives 0 or 1. */
export function inverseLerp(from: number, to: number, value: number): number {
  if (from === to) return value < from ? 0 : 1;
  return clamp01((value - from) / (to - from));
}

/** Hermite smoothstep: 0 below `edge0`, 1 above `edge1`, smooth in between. */
export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = inverseLerp(edge0, edge1, value);
  return t * t * (3 - 2 * t);
}

export type Easing = (t: number) => number;

export const linear: Easing = (t) => clamp01(t);

/**
 * A CSS `cubic-bezier(x1, y1, x2, y2)` timing function as a JavaScript function, so scripted motion
 * matches CSS transitions exactly. `x1` and `x2` must lie in 0..1 (as CSS requires), which makes
 * x(t) monotonic and the curve a function of x.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;

  const solveT = (x: number): number => {
    // Newton-Raphson converges in a few steps for well-behaved curves.
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const error = sampleX(t) - x;
      if (Math.abs(error) < 1e-6) return t;
      const slope = slopeX(t);
      if (Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    // Bisection for the flat stretches where Newton-Raphson stalls.
    let low = 0;
    let high = 1;
    t = x;
    for (let i = 0; i < 32; i += 1) {
      const value = sampleX(t);
      if (Math.abs(value - x) < 1e-6) break;
      if (value < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return t;
  };

  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return sampleY(solveT(x));
  };
}

/** The house curve: leaves quickly, settles slowly, never overshoots. */
export const easeHouse: Easing = cubicBezier(0.22, 1, 0.36, 1);

/**
 * Starts from rest and comes to rest. Used for camera travel that begins on a click (the walk to
 * a door), where the house curve's instant start would read as a jump cut.
 */
export const easeInOut: Easing = (t) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

export const easeOutCubic: Easing = (t) => 1 - (1 - clamp01(t)) ** 3;

export const easeInCubic: Easing = (t) => clamp01(t) ** 3;

export const easeInOutSine: Easing = (t) => 0.5 - Math.cos(Math.PI * clamp01(t)) / 2;

/**
 * Progress of a sub-range: 0 until `from`, 1 after `to`, linear in between. Lets several things
 * share one scroll progress, each with its own window.
 */
export function segment(progress: number, from: number, to: number): number {
  return inverseLerp(from, to, progress);
}
