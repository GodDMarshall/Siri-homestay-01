// When each view of a pinned scene is on screen. Pure arithmetic with no imports, because the
// browser needs it too (view-switch.tsx) and must not receive the photograph manifest with it.

/** When one view of a pinned scene is on screen, as shares (0 to 1) of the scene's progress. */
export interface ViewTiming {
  /** The picture starts to dissolve in. Below 0 for the first view, which is there from the start. */
  pictureFrom: number;
  /** The picture is fully in. */
  pictureIn: number;
  /** The words start to arrive. */
  wordsFrom: number;
  /** The words are fully in. */
  wordsIn: number;
  /** The words start to leave. Above 1 for the last view, whose words stay. */
  wordsOut: number;
  /** The words are gone. */
  wordsGone: number;
  /** The next picture covers this one completely (1 for the last view). */
  covered: number;
}

/** Share of one view's stretch of scrolling that a dissolve takes. */
export const VIEW_DISSOLVE = 0.34;

/**
 * Timings for `count` views shown one after another in a pinned scene. Each new picture dissolves
 * in over the one before, which stays underneath until it is covered, so the frame never dips to
 * the dark ground in between. The words change in the middle of the dissolve: the old ones leave
 * during its first half and the new ones arrive during its second.
 */
export function viewTimings(count: number): ViewTiming[] {
  if (!Number.isInteger(count) || count < 1) return [];
  const stretch = 1 / count;
  const dissolve = stretch * VIEW_DISSOLVE;
  return Array.from({ length: count }, (_, index) => {
    const first = index === 0;
    const last = index === count - 1;
    const pictureIn = first ? 0 : index * stretch;
    const nextIn = (index + 1) * stretch;
    return {
      pictureFrom: first ? -1 : pictureIn - dissolve,
      pictureIn,
      wordsFrom: first ? -1 : pictureIn - dissolve / 2,
      wordsIn: first ? 0 : pictureIn,
      wordsOut: last ? 2 : nextIn - dissolve,
      wordsGone: last ? 3 : nextIn - dissolve / 2,
      covered: last ? 1 : nextIn,
    };
  });
}

/**
 * A picture is brought back a little before it shows and let go a little after it is covered, so
 * it has been drawn in its place by the time it can be seen.
 */
export const ON_SCREEN_MARGIN = 0.02;

/**
 * Which pictures of a pinned scene are needed at `progress`: the one on show and, during a
 * dissolve, the one arriving over it. Everything else can let go of its drawing surface.
 */
export function viewsOnScreen(timings: readonly ViewTiming[], progress: number): boolean[] {
  return timings.map((timing, index) => {
    const arrived = index === 0 || progress > timing.pictureFrom - ON_SCREEN_MARGIN;
    const covered = index < timings.length - 1 && progress >= timing.covered + ON_SCREEN_MARGIN;
    return arrived && !covered;
  });
}

/** The attribute on each picture frame of a pinned scene of views. */
export const VIEW_FRAME_ATTRIBUTE = 'data-view-frame';
/** Set on a frame while its picture cannot be seen: the stylesheet takes it out of the layout. */
export const VIEW_AWAY_ATTRIBUTE = 'data-away';
