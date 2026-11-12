// Which of the three motion tiers a visitor gets (docs/ARCHITECTURE.md, section 11). The decision
// is a pure function of a handful of signals, so it can be tested as a table; reading the signals
// from the browser is kept separate.

export type MotionTier = 'full' | 'lite' | 'still';

/** `software` means WebGL exists but is drawn by the CPU, which is too slow for the depth shader. */
export type WebglSupport = 'hardware' | 'software' | 'none';

export interface TierSignals {
  /** The operating system asks for reduced motion. */
  prefersReducedMotion: boolean;
  /** The visitor switched "Reduce motion" on (saved in a cookie). */
  savedReduce: boolean;
  /** The main pointer is a finger. */
  coarsePointer: boolean;
  viewportWidth: number;
  viewportHeight: number;
  /** navigator.deviceMemory in GB, null where the browser does not say. */
  deviceMemory: number | null;
  /** navigator.hardwareConcurrency, null where the browser does not say. */
  hardwareConcurrency: number | null;
  /** The visitor asked the browser to save data. */
  saveData: boolean;
  webgl: WebglSupport;
}

export type TierReason =
  | 'reduced-motion'
  | 'saved-choice'
  | 'no-webgl'
  | 'touch'
  | 'small-viewport'
  | 'low-memory'
  | 'few-cores'
  | 'save-data'
  | 'software-webgl'
  | 'desktop'
  | 'forced';

export interface MotionCapabilities {
  tier: MotionTier;
  /** Whether depth stages may open a WebGL context. False in `still`, with Save-Data (no extra
   *  texture downloads) and when WebGL is software-rendered. */
  webgl: boolean;
  /** The first rule that decided the tier, for the test bench and for bug reports. */
  reason: TierReason;
}

export interface DetectOptions {
  /** Test bench only: use this tier whatever the signals say. */
  forceTier?: MotionTier | null;
  /** Test bench only: let a software renderer run the depth shader (headless browsers). */
  allowSoftwareWebgl?: boolean;
}

/** Below this width a viewport counts as small. */
export const SMALL_VIEWPORT_PX = 768;
/** At or below this many GB a device counts as low on memory. */
export const LOW_MEMORY_GB = 2;
/** At or below this many logical cores a device counts as slow. */
export const FEW_CORES = 2;

export function detectCapabilities(
  signals: TierSignals,
  options: DetectOptions = {},
): MotionCapabilities {
  const webglUsable =
    !signals.saveData &&
    (signals.webgl === 'hardware' ||
      (signals.webgl === 'software' && options.allowSoftwareWebgl === true));

  if (options.forceTier) {
    return {
      tier: options.forceTier,
      webgl: options.forceTier !== 'still' && webglUsable,
      reason: 'forced',
    };
  }

  const still = (reason: TierReason): MotionCapabilities => ({
    tier: 'still',
    webgl: false,
    reason,
  });
  const lite = (reason: TierReason): MotionCapabilities => ({
    tier: 'lite',
    webgl: webglUsable,
    reason,
  });

  // still: the visitor (or their device) asked for no motion, or there is nothing to draw with.
  if (signals.prefersReducedMotion) return still('reduced-motion');
  if (signals.savedReduce) return still('saved-choice');
  if (signals.webgl === 'none') return still('no-webgl');

  // lite: touch, small, short on memory or cores, saving data, or a CPU-drawn WebGL.
  if (signals.coarsePointer) return lite('touch');
  if (signals.viewportWidth < SMALL_VIEWPORT_PX) return lite('small-viewport');
  if (signals.deviceMemory !== null && signals.deviceMemory <= LOW_MEMORY_GB) {
    return lite('low-memory');
  }
  if (signals.hardwareConcurrency !== null && signals.hardwareConcurrency <= FEW_CORES) {
    return lite('few-cores');
  }
  if (signals.saveData) return lite('save-data');
  if (!webglUsable) return lite('software-webgl');

  return { tier: 'full', webgl: true, reason: 'desktop' };
}

export function detectTier(signals: TierSignals, options?: DetectOptions): MotionTier {
  return detectCapabilities(signals, options).tier;
}

const CONTEXT_NAMES = ['webgl2', 'webgl', 'experimental-webgl'] as const;

type AnyWebglContext = WebGLRenderingContext | WebGL2RenderingContext;

function isWebglContext(value: unknown): value is AnyWebglContext {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getExtension' in value &&
    'drawArrays' in value &&
    'isContextLost' in value
  );
}

/** Opens the best WebGL context the canvas offers: WebGL 2 first, then WebGL 1. */
export function openWebglContext(
  canvas: HTMLCanvasElement,
  attributes: WebGLContextAttributes,
): AnyWebglContext | null {
  for (const name of CONTEXT_NAMES) {
    try {
      const context: unknown = canvas.getContext(name, attributes);
      if (isWebglContext(context)) return context;
    } catch {
      // Some browsers throw instead of returning null when WebGL is blocked.
    }
  }
  return null;
}

/** Frees a context at once instead of waiting for garbage collection. */
export function releaseWebglContext(context: AnyWebglContext): void {
  context.getExtension('WEBGL_lose_context')?.loseContext();
}

/**
 * Tries WebGL once on a throwaway canvas. `failIfMajorPerformanceCaveat` separates a real GPU from
 * a software fallback.
 */
export function probeWebgl(doc: Document): WebglSupport {
  const strict = openWebglContext(doc.createElement('canvas'), {
    failIfMajorPerformanceCaveat: true,
  });
  if (strict) {
    releaseWebglContext(strict);
    return 'hardware';
  }
  const loose = openWebglContext(doc.createElement('canvas'), {});
  if (loose) {
    releaseWebglContext(loose);
    return 'software';
  }
  return 'none';
}

interface NavigatorHints {
  deviceMemory?: unknown;
  hardwareConcurrency?: unknown;
  connection?: { saveData?: unknown } | null;
}

function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Reads every signal except the saved choice and WebGL, which the caller supplies. */
export function readTierSignals(
  win: Window,
  extra: Pick<TierSignals, 'savedReduce' | 'webgl'>,
): TierSignals {
  const hints: NavigatorHints = win.navigator;
  const matches = (query: string) => win.matchMedia(query).matches;
  return {
    prefersReducedMotion: matches('(prefers-reduced-motion: reduce)'),
    savedReduce: extra.savedReduce,
    // A touch laptop keeps a fine primary pointer and stays on the full tier.
    coarsePointer: matches('(pointer: coarse)') || matches('(hover: none)'),
    viewportWidth: win.innerWidth,
    viewportHeight: win.innerHeight,
    deviceMemory: positiveNumber(hints.deviceMemory),
    hardwareConcurrency: positiveNumber(hints.hardwareConcurrency),
    saveData: hints.connection?.saveData === true,
    webgl: extra.webgl,
  };
}
