import type { ReactNode } from 'react';
import { getMedia, type MediaId } from '@/content/media';
import { evenStops, type CameraTrack } from '@/lib/cinema/camera';
import type { Point } from '@/lib/cinema/geometry';
import { stageMedia, stagePhoto } from './depth-stage';
import { StageCore } from './stage-core';

export interface SequenceFrame {
  /** Catalogue id of the photograph. */
  id: MediaId;
  /**
   * Scroll progress (0 to 1) at which this photograph is shown alone. Default: evenly spaced,
   * the first at 0 and the last at 1. Give it for every frame or for none.
   */
  at?: number;
  /** Camera poses over this photograph's own time on screen (0 = it starts to appear). */
  camera?: CameraTrack;
  /** The point zooms and pushes aim at. Default: the photograph's focus point. */
  anchor?: Point;
}

export interface PhotoSequenceProps {
  /** Two or more photographs, in order. */
  frames: readonly SequenceFrame[];
  /** Share of the scrolling between two photographs taken by the dissolve. Default 0.6. */
  overlap?: number;
  /**
   * How much a dissolve follows depth, 0 to 1: above 0 the far parts of the photograph change
   * first (the sky before the ground). Default 0.6. Only the WebGL dissolve can do this.
   */
  depthBias?: number;
  /** Follow the pointer on the full tier. Default true. */
  parallax?: boolean;
  strength?: number;
  focalDepth?: number;
  exposure?: number;
  vignette?: number;
  grain?: number;
  /** `sizes` of the still photographs. Default "100vw". */
  sizes?: string;
  /** The first photograph loads at once. */
  priority?: boolean;
  /** Fill the nearest positioned ancestor (default) or take the first photograph's proportions. */
  fill?: boolean;
  className?: string;
  children?: ReactNode;
}

/**
 * Several photographs of the same place scrubbed by the scroll position of the surrounding
 * `ScrollScene`, each dissolving into the next while the camera moves slowly.
 *
 *  - full tier: one WebGL canvas dissolves between the photographs and their depth maps;
 *  - lite tier: the still photographs are layered and cross-faded;
 *  - still tier: the photographs follow each other as figures with their captions.
 */
export function PhotoSequence({
  frames,
  overlap = 0.6,
  depthBias = 0.6,
  parallax = true,
  strength = 1,
  focalDepth = 0.5,
  exposure = 0,
  vignette = 0,
  grain = 0,
  sizes = '100vw',
  priority = false,
  fill = true,
  className,
  children,
}: PhotoSequenceProps) {
  const explicit = frames.every((frame) => frame.at !== undefined);
  const stops = explicit ? frames.map((frame) => frame.at ?? 0) : evenStops(frames.length);
  return (
    <StageCore
      frames={frames.map((frame, index) => ({
        id: frame.id,
        media: stageMedia(frame.id),
        photo: stagePhoto(frame.id, sizes, priority && index === 0),
        caption: getMedia(frame.id).caption,
        camera: frame.camera,
        anchor: frame.anchor,
      }))}
      stops={stops}
      overlap={overlap}
      depthBias={depthBias}
      parallax={parallax}
      strength={strength}
      focalDepth={focalDepth}
      drift={null}
      exposure={exposure}
      vignette={vignette}
      grain={grain}
      webglOn="full"
      figures
      fill={fill}
      className={className}
    >
      {children}
    </StageCore>
  );
}
