// Camera moves for the room journeys. Each move was chosen for what its photograph holds: where
// the bed, the window or the open door stands in that frame. A move only reframes the photograph;
// it never shows anything the photograph does not contain. Plain data, so server components can
// hand it to the motion engine as it is.
import type { CameraKey, CameraPose, CameraTrack } from '@/lib/cinema/camera';
import type { Point } from '@/lib/cinema/geometry';
import type { ViewTiming } from './timing';

type Pose = Partial<Omit<CameraPose, 'exposure' | 'vignette' | 'grain'>>;

export interface ViewMove {
  /** Where the camera starts as the view arrives. */
  from: Pose;
  /** Where it has drifted to when the view leaves. */
  to: Pose;
  /** The point of the photograph (fractions) the zoom and the push aim at. */
  anchor: Point;
  /** Share of the tier's parallax limit: lower where thin things (bamboo, curtain rods) would tear. */
  strength?: number;
}

/** The slow push towards the bed that the hero makes while its scene is pinned. */
const BED_MOVES: Record<string, ViewMove> = {
  // The bed fills the lower left; the camera closes on the pillows and the magenta throw.
  'timber-bed': {
    from: {},
    to: { zoom: 1.1, push: 0.8, panX: -0.2 },
    anchor: { x: 0.33, y: 0.7 },
  },
  // The bed stands in the middle, beside the sliding glass doors.
  'garden-bed': {
    from: {},
    to: { zoom: 1.1, push: 0.8, panX: 0.1 },
    anchor: { x: 0.47, y: 0.66 },
  },
  'white-bed': {
    from: {},
    to: { zoom: 1.1, push: 0.8, panX: -0.15 },
    anchor: { x: 0.36, y: 0.68 },
  },
};

/** The drift across each of the other views of a room. */
const VIEW_MOVES: Record<string, ViewMove> = {
  // From the bedside table on the left across the bed to the window and the sofa chair.
  'timber-bed-side': {
    from: { zoom: 1.03, panX: -0.7 },
    to: { zoom: 1.09, push: 0.6, panX: 0.65 },
    anchor: { x: 0.62, y: 0.55 },
  },
  // From the picture window on the left to the wardrobe and the desk beside it.
  'timber-window': {
    from: { zoom: 1.03, panX: -0.85 },
    to: { zoom: 1.08, push: 0.5, panX: 0.3 },
    anchor: { x: 0.4, y: 0.5 },
  },
  // From the dressing table past the wardrobe to the bathroom door on the right.
  'timber-wardrobe': {
    from: { zoom: 1.02, panX: -0.6 },
    to: { zoom: 1.1, push: 0.7, panX: 0.9 },
    anchor: { x: 0.8, y: 0.55 },
  },
  // From the green curtains and the TV towards the open door and the courtyard beyond it.
  'garden-door-view': {
    from: { zoom: 1.02, panX: -0.75 },
    to: { zoom: 1.14, push: 0.9, panX: 0.95 },
    anchor: { x: 0.86, y: 0.5 },
    strength: 0.8,
  },
  // From the corner of the bed across the sofa chair to the dressing table and the door.
  'white-dresser': {
    from: { zoom: 1.03, panX: 0.75 },
    to: { zoom: 1.1, push: 0.5, panX: -0.55 },
    anchor: { x: 0.36, y: 0.5 },
  },
};

const GENTLE_MOVE: ViewMove = {
  from: { zoom: 1.02 },
  to: { zoom: 1.08, push: 0.5 },
  anchor: { x: 0.5, y: 0.5 },
};

export interface StageMove {
  camera: CameraTrack;
  anchor: Point;
  strength: number;
}

function track(move: ViewMove, from: number, to: number): StageMove {
  const start: CameraKey = { at: Math.max(0, from), ...move.from };
  const end: CameraKey = { at: Math.min(1, Math.max(to, start.at + 0.01)), ...move.to };
  return { camera: [start, end], anchor: move.anchor, strength: move.strength ?? 1 };
}

/**
 * The hero's move over the whole of its pinned scene. It starts from the photograph at rest,
 * which is the frame the doorway transition lands on.
 */
export function bedMove(mediaId: string): StageMove {
  return track(BED_MOVES[mediaId] ?? { ...GENTLE_MOVE, from: {} }, 0, 1);
}

/** The drift across one view, from the moment its picture starts to arrive until it is covered. */
export function viewMove(mediaId: string, timing: ViewTiming): StageMove {
  return track(VIEW_MOVES[mediaId] ?? GENTLE_MOVE, timing.pictureFrom, timing.covered);
}
