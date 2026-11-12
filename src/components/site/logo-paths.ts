// The drawing of the mark, shared by the Logo component and the generated touch icon.
// src/app/icon.svg repeats these paths by hand: keep the three in step.
// Coordinates are in a 48 x 48 box.

/** One roof line: up to the ridge, down the far slope, and the upturned eave. */
export const ROOF_PATH = 'M3.5 22.5 23.5 7.5 40 19.9c2.2 1.6 4.2 1.4 5.3-2.3';
export const ROOF_STROKE_WIDTH = 2.75;

/** The stem of the sprig that stands under the roof. */
export const STEM_PATH = 'M23.5 25v17';
export const STEM_STROKE_WIDTH = 2;

/** Three leaves: the tip, then one to each side at different heights. */
export const LEAF_PATHS = [
  'M23.5 26.8c-3-3.1-3.2-7.5 0-12.6 3.2 5.1 3 9.5 0 12.6z',
  'M23.5 37.8c-5.3.4-9-2.9-10.3-8.3 5.5-.3 9.4 2.7 10.3 8.3z',
  'M23.5 33.8c.9-5.6 4.8-8.6 10.3-8.3-1.3 5.4-5 8.7-10.3 8.3z',
] as const;
