// A page may hold several depth stages, but a browser only allows a limited number of WebGL
// contexts (as few as eight on phones) and silently destroys the oldest when the limit is passed.
// Stages therefore ask here before opening a context. When the budget is full, the stage that has
// been off screen the longest gives its context up and falls back to its still photograph.

export interface ContextHolder {
  /** True while the stage is on screen: such a stage is never asked to give up its context. */
  isVisible(): boolean;
  /** Called when the stage must let go of its context. It must end by calling `releaseContext`. */
  evict(): void;
}

const holders = new Map<ContextHolder, number>();
let clock = 0;

/** Marks the holder as recently used. */
export function touchContext(holder: ContextHolder): void {
  if (holders.has(holder)) {
    clock += 1;
    holders.set(holder, clock);
  }
}

/** Asks for room to open one more context. False means: stay on the still photograph for now. */
export function acquireContext(holder: ContextHolder, limit: number): boolean {
  if (holders.has(holder)) {
    touchContext(holder);
    return true;
  }
  while (holders.size >= limit) {
    let oldest: ContextHolder | null = null;
    let oldestUse = Number.POSITIVE_INFINITY;
    for (const [candidate, lastUse] of holders) {
      if (candidate.isVisible() || lastUse >= oldestUse) continue;
      oldest = candidate;
      oldestUse = lastUse;
    }
    if (!oldest) return false;
    oldest.evict();
    // A holder that does not let go would make this loop endless.
    holders.delete(oldest);
  }
  clock += 1;
  holders.set(holder, clock);
  return true;
}

export function releaseContext(holder: ContextHolder): void {
  holders.delete(holder);
}

/** Number of contexts currently accounted for, for the test bench. */
export function liveContexts(): number {
  return holders.size;
}
