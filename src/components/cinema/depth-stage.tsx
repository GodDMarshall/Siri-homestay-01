import type { ReactNode } from 'react';
import { Photo } from '@/components/site/photo';
import { getMedia, type MediaId } from '@/content/media';
import type { CameraTrack } from '@/lib/cinema/camera';
import type { Point } from '@/lib/cinema/geometry';
import type { StageDrift } from '@/lib/cinema/stage-controller';
import type { StageMedia } from '@/lib/cinema/variants';
import styles from './cinema.module.css';
import { StageCore } from './stage-core';

/** The part of a manifest entry that travels to the browser with a stage. */
export function stageMedia(id: MediaId): StageMedia {
  const item = getMedia(id);
  return {
    aspectRatio: item.aspectRatio,
    focus: item.focus,
    webp: item.webp,
    depth: item.depth,
  };
}

/** The still photograph under a stage's canvas. */
export function stagePhoto(id: MediaId, sizes: string, priority: boolean): ReactNode {
  return (
    <Photo
      id={id}
      sizes={sizes}
      priority={priority}
      fit="cover"
      focus
      className={styles.stagePhoto}
    />
  );
}

export const DEFAULT_DRIFT: Readonly<StageDrift> = { zoom: 1.05, push: 0.5, durationMs: 14000 };

export interface DepthStageProps {
  /** Catalogue id of the photograph. */
  id: MediaId;
  /** `sizes` of the still photograph. Default "100vw" (a full-bleed stage). */
  sizes?: string;
  /** For the first stage of a page: the photograph loads at once. */
  priority?: boolean;
  /**
   * Follow the pointer (full tier) or the tilt of the phone once the visitor allowed it (lite
   * tier). Default true.
   */
  parallax?: boolean;
  /** Share of the tier's parallax limit, 0 to 1. Default 1. */
  strength?: number;
  /** The depth (0 far to 1 near) that stays put while the camera moves sideways. Default 0.5. */
  focalDepth?: number;
  /** Camera poses over the progress of the surrounding `ScrollScene`. */
  camera?: CameraTrack;
  /** The point (fractions of the photograph) zooms and pushes aim at. Default: its focus point. */
  anchor?: Point;
  /**
   * A slow move that plays once while the stage is on screen, whatever the scroll position:
   * `true` for the default (a 14 second push-in), or its own values.
   */
  drift?: boolean | Partial<StageDrift>;
  /** Exposure in stops added to every frame. Default 0. */
  exposure?: number;
  /** Darkening towards the corners, 0 to 1. Default 0. */
  vignette?: number;
  /** Grain drawn into the canvas, 0 to 1. Default 0. */
  grain?: number;
  /**
   * `true` (default): fill the nearest positioned ancestor, e.g. the stage of a `ScrollScene`.
   * `false`: a block with the photograph's own proportions.
   */
  fill?: boolean;
  className?: string;
  /** `Hotspot`s, positioned over the photograph. */
  children?: ReactNode;
}

/**
 * One photograph given depth: a WebGL canvas displaces it by its depth map as the camera moves
 * sideways (pointer or tilt) or pushes in (scroll or time). Until the first frame is drawn, and
 * wherever WebGL is not used, the ordinary still photograph is shown instead.
 */
export function DepthStage({
  id,
  sizes = '100vw',
  priority = false,
  parallax = true,
  strength = 1,
  focalDepth = 0.5,
  camera,
  anchor,
  drift = false,
  exposure = 0,
  vignette = 0,
  grain = 0,
  fill = true,
  className,
  children,
}: DepthStageProps) {
  const resolvedDrift =
    drift === false ? null : { ...DEFAULT_DRIFT, ...(drift === true ? {} : drift) };
  return (
    <StageCore
      frames={[
        { id, media: stageMedia(id), photo: stagePhoto(id, sizes, priority), camera, anchor },
      ]}
      stops={[0]}
      overlap={1}
      depthBias={0}
      parallax={parallax}
      strength={strength}
      focalDepth={focalDepth}
      drift={resolvedDrift}
      exposure={exposure}
      vignette={vignette}
      grain={grain}
      webglOn="motion"
      figures={false}
      fill={fill}
      className={className}
    >
      {children}
    </StageCore>
  );
}
