// One requestAnimationFrame loop for the whole motion system. Scenes, stages and inputs subscribe
// while they have something to animate and unsubscribe when they come to rest, so an idle page
// asks for no frames at all. The loop also stops while the tab is hidden.

/**
 * Callbacks run in three passes per frame so that nothing reads layout after something else has
 * written styles in the same frame:
 *
 *  - `measure`: read the DOM (rectangles, scroll position) and inputs;
 *  - `update`: derive state from what was measured;
 *  - `render`: write styles and draw.
 */
export type FramePhase = 'measure' | 'update' | 'render';

/** @param time timestamp of the frame in ms; @param dtMs time since the previous frame, capped. */
export type FrameCallback = (time: number, dtMs: number) => void;

export interface FrameStats {
  /** Frames run since the loop was created. */
  frames: number;
  /** Time spent inside subscribers during the last frame, in ms. */
  lastCostMs: number;
  /** The most expensive frame since `resetStats()`. */
  maxCostMs: number;
  /** Sum of all frame costs since `resetStats()`, with the number of frames it covers. */
  totalCostMs: number;
  measuredFrames: number;
}

export interface FrameLoop {
  /** Adds a callback; returns the function that removes it. Adding twice is two subscriptions. */
  subscribe(callback: FrameCallback, phase?: FramePhase): () => void;
  /** True while a frame is requested. */
  readonly running: boolean;
  /** Number of live subscriptions. */
  readonly size: number;
  readonly stats: Readonly<FrameStats>;
  resetStats(): void;
}

/** The parts of the browser the loop needs; tests pass a fake. */
export interface FrameHost {
  requestAnimationFrame(callback: (time: number) => void): number;
  cancelAnimationFrame(handle: number): void;
  now(): number;
  /** Null where there is no document (the loop then never pauses for visibility). */
  document: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> | null;
}

const PHASES: readonly FramePhase[] = ['measure', 'update', 'render'];

/** A step longer than this is treated as a pause (tab switch, debugger), not as elapsed motion. */
export const MAX_FRAME_DT_MS = 100;
const FIRST_FRAME_DT_MS = 1000 / 60;

export function createFrameLoop(host: FrameHost): FrameLoop {
  const subscribers: Record<FramePhase, Set<{ callback: FrameCallback }>> = {
    measure: new Set(),
    update: new Set(),
    render: new Set(),
  };
  const stats: FrameStats = {
    frames: 0,
    lastCostMs: 0,
    maxCostMs: 0,
    totalCostMs: 0,
    measuredFrames: 0,
  };
  let handle: number | null = null;
  let lastTime: number | null = null;
  let listening = false;

  const size = () => subscribers.measure.size + subscribers.update.size + subscribers.render.size;

  const tick = (time: number) => {
    handle = null;
    const dt = lastTime === null ? FIRST_FRAME_DT_MS : Math.min(time - lastTime, MAX_FRAME_DT_MS);
    lastTime = time;
    const startedAt = host.now();
    for (const phase of PHASES) {
      // A copy, so callbacks may unsubscribe themselves; anything subscribed to a later phase
      // during an earlier one still runs in this frame.
      for (const entry of Array.from(subscribers[phase])) {
        if (subscribers[phase].has(entry)) entry.callback(time, dt > 0 ? dt : FIRST_FRAME_DT_MS);
      }
    }
    const cost = host.now() - startedAt;
    stats.frames += 1;
    stats.lastCostMs = cost;
    stats.totalCostMs += cost;
    stats.measuredFrames += 1;
    if (cost > stats.maxCostMs) stats.maxCostMs = cost;
    schedule();
  };

  const schedule = () => {
    if (handle !== null) return;
    if (size() === 0 || host.document?.hidden) {
      // Forget the last timestamp so the first frame after a pause does not see a huge step.
      lastTime = null;
      return;
    }
    handle = host.requestAnimationFrame(tick);
  };

  const onVisibilityChange = () => {
    if (host.document?.hidden) {
      if (handle !== null) {
        host.cancelAnimationFrame(handle);
        handle = null;
      }
      lastTime = null;
    } else {
      schedule();
    }
  };

  const syncVisibilityListener = () => {
    const wanted = size() > 0;
    if (wanted === listening || !host.document) return;
    listening = wanted;
    if (wanted) host.document.addEventListener('visibilitychange', onVisibilityChange);
    else host.document.removeEventListener('visibilitychange', onVisibilityChange);
  };

  return {
    subscribe(callback, phase = 'update') {
      const entry = { callback };
      subscribers[phase].add(entry);
      syncVisibilityListener();
      schedule();
      return () => {
        if (!subscribers[phase].delete(entry)) return;
        syncVisibilityListener();
        if (size() === 0 && handle !== null) {
          host.cancelAnimationFrame(handle);
          handle = null;
          lastTime = null;
        }
      };
    },
    get running() {
      return handle !== null;
    },
    get size() {
      return size();
    },
    stats,
    resetStats() {
      stats.lastCostMs = 0;
      stats.maxCostMs = 0;
      stats.totalCostMs = 0;
      stats.measuredFrames = 0;
    },
  };
}

let shared: FrameLoop | null = null;

/** The page's single loop. Browser only: call it from effects and event handlers, never in render. */
export function frameLoop(): FrameLoop {
  shared ??= createFrameLoop({
    requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
    cancelAnimationFrame: (handle) => window.cancelAnimationFrame(handle),
    now: () => performance.now(),
    document,
  });
  return shared;
}
