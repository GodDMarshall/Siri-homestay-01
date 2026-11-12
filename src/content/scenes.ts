// How the homepage film is shot: which photograph each scene of src/content/home.ts is shown
// with, how each one is cropped, how the camera moves over it and when the words arrive.
//
// Every number of the homepage lives here, so a scene can be retimed or reframed without touching
// a component. No public sentence lives here: the words are in home.ts and the photograph captions
// in the manifest. Photographs are named by catalogue id under the keys `mediaId` and `mediaIds`
// only, as everywhere else in src/content.
//
// Units used throughout:
//  - "progress" is the scroll progress of a pinned act, 0 (pinned) to 1 (released);
//  - points are fractions of a photograph from its top-left corner;
//  - camera keys are those of the motion engine (docs/MOTION.md, "DepthStage").

import type { HomeSceneId } from '@/content/home';
import type { CameraTrack } from '@/lib/cinema/camera';

export interface ScenePoint {
  x: number;
  y: number;
}

/** A stretch of an act's scroll progress. */
export interface ProgressRange {
  from: number;
  to: number;
}

/**
 * The crop of a photograph in a frame of another shape. `x` decides what is kept when the frame
 * is narrower than the photograph (a phone held upright); `y` decides it when the frame is wider.
 * So one point holds the framing for both viewport shapes.
 */
export type CropFocus = ScenePoint;

// ---------------------------------------------------------------------------------------------
// Pinned acts: a photograph, or several, behind words that come and go with the scroll.

export interface FilmFrame {
  mediaId: string;
  /** Progress at which this photograph is shown alone. Ascending within a stage. */
  at: number;
  /** Replaces the catalogue's focus point for this scene. */
  focus?: CropFocus;
  /** The point zooms and pushes aim at. Default: the focus point. */
  anchor?: ScenePoint;
  /** Camera keys over the photograph's own time on screen (0 = it starts to appear, 1 = gone). */
  camera: CameraTrack;
  /** Progress over which the photograph's catalogue caption is shown. */
  caption: ProgressRange;
}

export interface FilmDrift {
  zoom: number;
  push: number;
  durationMs: number;
}

export interface FilmStage {
  /** Tiers that draw the stage with WebGL: `motion` is full and lite, `full` is full only. */
  webgl: 'motion' | 'full';
  frames: readonly FilmFrame[];
  /** Share of the scrolling between two photographs taken by the dissolve. */
  overlap: number;
  /** How much a dissolve follows depth (the far parts change first). */
  depthBias: number;
  /** Follow the pointer (full tier) or the tilt of a phone once allowed. */
  parallax: boolean;
  /** Share of the tier's parallax limit, 0 to 1. */
  strength: number;
  /** The depth (0 far to 1 near) that stays put while the camera moves sideways. */
  focalDepth: number;
  vignette: number;
  /** A slow move played once when the stage first comes on screen, whatever the scroll position. */
  drift: FilmDrift | null;
  /** A stage laid over the one before it: the stretch of progress over which it fades in. */
  enter: ProgressRange | null;
}

/** How a beat is laid out where nothing is pinned (reduced motion, no JavaScript). */
export type StillLayout =
  /** One photograph edge to edge with the words over its darker part. */
  | 'cover'
  /** One photograph beside the words. */
  | 'split'
  /** Two photographs side by side above the words. */
  | 'pair';

export interface StillPlate {
  mediaId: string;
  focus?: CropFocus;
}

/** One caption of an act: words of a homepage scene, shown over a stretch of the progress. */
export interface FilmBeat {
  /** The scene of src/content/home.ts whose words these are. */
  scene: HomeSceneId;
  /** Carries the scene's eyebrow and heading. Exactly one beat per scene does. */
  heading: boolean;
  /** Which sentences of the scene's text: all of them, the first, or all but the first. */
  sentences: 'all' | 'first' | 'rest';
  /** Carries the scene's link. */
  link: boolean;
  /** Progress at which the words have fully arrived (0: there from the start). */
  from: number;
  /** Progress at which they start to leave (1: they stay to the end). */
  to: number;
  /**
   * The same two moments on an upright screen, where the words stand on the ground under the
   * picture: there the stretch between two captions would leave that ground empty, so one caption
   * hands over to the next almost at once.
   */
  upright: ProgressRange;
  still: {
    layout: StillLayout;
    plates: readonly StillPlate[];
  };
}

export type FilmActId = 'arrival' | 'night-path' | 'enquire';

export interface FilmAct {
  id: FilmActId;
  /** Height of the act in viewport heights; the picture is pinned for `length - 1` of them. */
  length: { full: number; lite: number };
  /** The bars that open onto the picture, and the share of the frame each keeps afterwards. */
  letterbox: { rest: number; delayMs: number; durationMs: number } | null;
  /** Opacity of the film grain over the picture. */
  grain: number;
  /** Share of an act's progress a caption takes to arrive and to leave. */
  fade: number;
  stages: readonly FilmStage[];
  beats: readonly FilmBeat[];
}

/**
 * How an act is laid out on an upright screen (a phone held upright, a tablet in portrait): the
 * picture takes the upper `pictureShare` of the screen's height and the words stand on the dark
 * ground under it. A full-height crop of a landscape photograph would show barely a third of it,
 * enlarged past what a 1,300 px photograph can stand.
 */
export const uprightScreen = {
  /** A viewport at most this wide for its height (width over height) counts as upright. */
  maxViewportAspect: 4 / 5,
  /** Share of the screen's height the picture takes. */
  pictureShare: 0.64,
} as const;

/** The vanishing point of the night path: where its paving stones converge. */
const PATH_VANISHING_POINT: ScenePoint = { x: 0.53, y: 0.45 };

export const filmActs: Readonly<Record<FilmActId, FilmAct>> = {
  // Scenes 1 and 2. One pinned picture: the dusk view, pushed into slowly, dissolves into the
  // same villas by day. The two photographs share a vantage but are not aligned, so the day view
  // is held closer and to the right: the right-hand villas of both then sit near each other, and
  // the far-left edge of the day photograph (a small figure by a car) never enters the frame.
  arrival: {
    id: 'arrival',
    length: { full: 3.4, lite: 2.6 },
    letterbox: { rest: 0.05, delayMs: 250, durationMs: 1900 },
    grain: 0.1,
    fade: 0.06,
    stages: [
      {
        webgl: 'full',
        overlap: 0.72,
        depthBias: 0.6,
        parallax: true,
        strength: 1,
        focalDepth: 0.4,
        vignette: 0.22,
        drift: { zoom: 1.04, push: 0.5, durationMs: 12000 },
        enter: null,
        frames: [
          {
            mediaId: 'ext-wide-dusk',
            at: 0.08,
            // Upright frames keep the nearer, left-hand villa whole.
            focus: { x: 0.14, y: 0.47 },
            anchor: { x: 0.4, y: 0.5 },
            camera: [
              { at: 0, zoom: 1, push: 0 },
              { at: 1, zoom: 1.1, push: 0.8 },
            ],
            caption: { from: 0, to: 0.2 },
          },
          {
            mediaId: 'ext-wide-day',
            at: 0.74,
            // Held against its right-hand edge at every screen shape: an upright frame keeps the
            // right-hand villa, a wide one loses the far left (see `cropGuards`). The anchor sits
            // just inside that edge, so the closer view is always part of the wider one.
            focus: { x: 1, y: 0.46 },
            anchor: { x: 0.97, y: 0.47 },
            camera: [
              { at: 0, zoom: 1.3 },
              { at: 1, zoom: 1.38 },
            ],
            caption: { from: 0.64, to: 1 },
          },
        ],
      },
    ],
    beats: [
      {
        scene: 'arrival',
        heading: true,
        sentences: 'all',
        link: false,
        from: 0,
        to: 0.2,
        upright: { from: 0, to: 0.3 },
        still: {
          layout: 'cover',
          plates: [{ mediaId: 'ext-wide-dusk', focus: { x: 0.14, y: 0.47 } }],
        },
      },
      {
        scene: 'morning',
        heading: true,
        sentences: 'all',
        link: false,
        from: 0.64,
        to: 1,
        upright: { from: 0.46, to: 1 },
        still: {
          layout: 'split',
          plates: [{ mediaId: 'ext-wide-day', focus: { x: 1, y: 0.46 } }],
        },
      },
    ],
  },

  // Scene 4. The camera walks along the path towards the lamp (the push follows the depth map),
  // and the courtyard comes up out of the far end: first at dusk, then at night.
  'night-path': {
    id: 'night-path',
    length: { full: 4, lite: 3 },
    letterbox: { rest: 0.05, delayMs: 0, durationMs: 1200 },
    grain: 0.1,
    fade: 0.06,
    stages: [
      {
        webgl: 'motion',
        overlap: 1,
        depthBias: 0,
        parallax: true,
        strength: 1,
        focalDepth: 0.5,
        vignette: 0.3,
        drift: null,
        enter: null,
        frames: [
          {
            mediaId: 'ext-path-night',
            at: 0,
            anchor: PATH_VANISHING_POINT,
            // The walk ends where the courtyard has covered it: the last stretch of a push this
            // deep goes soft, so it is never held on screen.
            camera: [
              { at: 0, zoom: 1, push: 0 },
              { at: 0.5, zoom: 1.28, push: 1 },
              { at: 0.62, zoom: 1.35, push: 1 },
            ],
            caption: { from: 0, to: 0.42 },
          },
        ],
      },
      {
        webgl: 'full',
        overlap: 0.5,
        depthBias: 0.5,
        parallax: true,
        strength: 1,
        focalDepth: 0.5,
        vignette: 0.28,
        drift: null,
        enter: { from: 0.44, to: 0.56 },
        frames: [
          {
            mediaId: 'ext-courtyard-dusk',
            at: 0.56,
            anchor: { x: 0.42, y: 0.5 },
            camera: [
              { at: 0.5, zoom: 1.03, push: 0 },
              { at: 1, zoom: 1.12, push: 0.5 },
            ],
            caption: { from: 0.56, to: 0.7 },
          },
          {
            mediaId: 'ext-courtyard-night',
            at: 0.96,
            camera: [
              { at: 0, zoom: 1.1 },
              { at: 1, zoom: 1 },
            ],
            caption: { from: 0.86, to: 1 },
          },
        ],
      },
    ],
    beats: [
      {
        scene: 'night-path',
        heading: true,
        sentences: 'first',
        link: false,
        from: 0,
        to: 0.38,
        upright: { from: 0, to: 0.48 },
        still: {
          layout: 'cover',
          plates: [{ mediaId: 'ext-path-night' }],
        },
      },
      {
        scene: 'night-path',
        heading: false,
        sentences: 'rest',
        link: true,
        from: 0.72,
        to: 1,
        upright: { from: 0.62, to: 1 },
        still: {
          layout: 'pair',
          plates: [{ mediaId: 'ext-courtyard-dusk' }, { mediaId: 'ext-courtyard-night' }],
        },
      },
    ],
  },

  // Scene 9. Not pinned (length 1): one villa at dusk, drifting, behind the closing invitation.
  enquire: {
    id: 'enquire',
    length: { full: 1, lite: 1 },
    letterbox: null,
    grain: 0.1,
    fade: 0.06,
    stages: [
      {
        webgl: 'motion',
        overlap: 1,
        depthBias: 0,
        parallax: true,
        strength: 1,
        focalDepth: 0.5,
        vignette: 0.35,
        drift: { zoom: 1.05, push: 0.5, durationMs: 14000 },
        enter: null,
        frames: [
          {
            mediaId: 'ext-villa-dusk',
            at: 0,
            focus: { x: 0.5, y: 0.42 },
            camera: [{ at: 0, zoom: 1 }],
            caption: { from: 0, to: 1 },
          },
        ],
      },
    ],
    beats: [
      {
        scene: 'enquire',
        heading: true,
        sentences: 'all',
        link: true,
        from: 0,
        to: 1,
        upright: { from: 0, to: 1 },
        still: {
          layout: 'cover',
          plates: [{ mediaId: 'ext-villa-dusk', focus: { x: 0.5, y: 0.42 } }],
        },
      },
    ],
  },
};

// ---------------------------------------------------------------------------------------------
// Reading scenes: photographs as prints beside the words, on a day or a night surface.

/** Shapes a print may be cropped to. */
export type PrintAspect = '3/2' | '4/3' | '5/4' | '1/1' | '4/5';

export interface ScenePrint {
  mediaId: string;
  aspect: PrintAspect;
  focus?: CropFocus;
  /**
   * How far the print travels against the page while it crosses the screen, as a share of its
   * own height (0 = it moves with the page). Different rates give the collage its depth.
   */
  drift: number;
}

/** One stop of the route strip of scene 8: a road or a junction of the road sketch, by id. */
export type RouteStop = { road: string } | { node: string };

export type SceneBinding =
  /** Shown inside a pinned act, as one or more of its beats. */
  | { kind: 'film'; act: FilmActId }
  | {
      kind: 'reading';
      surface: 'day' | 'night';
      prints: readonly ScenePrint[];
      /** The way in, as stops of the road sketch in src/content/location.ts. */
      route?: readonly RouteStop[];
    };

export const sceneBindings: Readonly<Record<HomeSceneId, SceneBinding>> = {
  arrival: { kind: 'film', act: 'arrival' },
  morning: { kind: 'film', act: 'arrival' },
  grounds: {
    kind: 'reading',
    surface: 'day',
    prints: [
      { mediaId: 'ext-villas-day', aspect: '3/2', drift: 0.04 },
      // Kept to the open door, the window and the bamboo beside it.
      { mediaId: 'ext-door-path', aspect: '4/5', focus: { x: 0.06, y: 0.5 }, drift: 0.14 },
      { mediaId: 'ext-villa-gable', aspect: '3/2', drift: 0.09 },
    ],
  },
  'night-path': { kind: 'film', act: 'night-path' },
  'choose-a-door': { kind: 'reading', surface: 'night', prints: [] },
  lawn: {
    kind: 'reading',
    surface: 'day',
    prints: [
      { mediaId: 'lawn-day', aspect: '4/3', drift: 0.05 },
      { mediaId: 'lawn-night', aspect: '4/3', drift: 0.12 },
    ],
  },
  table: {
    kind: 'reading',
    surface: 'night',
    // Held to the right: see `cropGuards` for the left edge.
    prints: [{ mediaId: 'dining', aspect: '5/4', focus: { x: 1, y: 0.58 }, drift: 0.06 }],
  },
  'finding-us': {
    kind: 'reading',
    surface: 'day',
    prints: [],
    route: [
      { road: 'ig-road-towards-mudigere' },
      { node: 'mallanduru-circle' },
      { road: 'mallanduru-road' },
      { node: 'joladal-circle' },
      { node: 'homestay' },
    ],
  },
  enquire: { kind: 'film', act: 'enquire' },
};

/** The acts in the order they appear on the page. */
export const filmActOrder: readonly FilmActId[] = ['arrival', 'night-path', 'enquire'];

/**
 * The id of the page section a scene is found in: its own, or its act's for a scene that is a
 * beat of a pinned act (Morning lives in the Arrival act).
 */
export function sceneSectionId(scene: HomeSceneId): string {
  const binding = sceneBindings[scene];
  return binding.kind === 'film' ? binding.act : scene;
}

// ---------------------------------------------------------------------------------------------
// Parts of photographs that must stay out of every frame until the client has answered the
// consent question (docs/source/PROPERTY_FACTS.md, "To confirm", point 9). The unit test works
// out every crop above, at every screen shape, and fails if one reaches into a guarded strip.

export interface CropGuard {
  mediaId: string;
  /** The photograph may not be shown left of this fraction of its width. */
  minLeft: number;
}

export const cropGuards: readonly CropGuard[] = [
  // A person stands beside a parked car at the far left of the daytime wide view.
  { mediaId: 'ext-wide-day', minLeft: 0.21 },
  // A foot and a hand show past the wall at the left edge of the dining room.
  { mediaId: 'dining', minLeft: 0.14 },
];

/** Width over height of a print shape. */
export function printAspectRatio(aspect: PrintAspect): number {
  const [width, height] = aspect.split('/').map(Number);
  return (width ?? 1) / (height ?? 1);
}

/**
 * The widest a still plate is ever shown, as width over height, by layout. A `cover` plate fills
 * the screen and can be any shape; the others are boxes the stylesheet sizes
 * (src/components/home/home.module.css keeps to these).
 */
export const stillPlateMaxAspect: Readonly<Record<StillLayout, number>> = {
  cover: Number.POSITIVE_INFINITY,
  split: 1,
  pair: 1.5,
};
