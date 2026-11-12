'use client';

import clsx from 'clsx';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { stageOverscan, type CameraTrack } from '@/lib/cinema/camera';
import type { Point } from '@/lib/cinema/geometry';
import { StageController, type StageDrift } from '@/lib/cinema/stage-controller';
import type { StageMedia } from '@/lib/cinema/variants';
import styles from './cinema.module.css';
import { useMotion } from './motion-provider';
import { useScene } from './scroll-scene';

export interface StageCoreFrame {
  /** Catalogue id, used as the React key. */
  id: string;
  media: StageMedia;
  /** The still photograph (a `Photo`), rendered on the server. */
  photo: ReactNode;
  /** Shown under the photograph when the frames are figures. */
  caption?: string;
  camera?: CameraTrack;
  anchor?: Point;
}

export interface StageCoreProps {
  frames: readonly StageCoreFrame[];
  stops: readonly number[];
  overlap: number;
  depthBias: number;
  parallax: boolean;
  strength: number;
  focalDepth: number;
  drift: StageDrift | null;
  exposure: number;
  vignette: number;
  grain: number;
  /** Which tiers draw with WebGL: `motion` = full and lite, `full` = full only. */
  webglOn: 'motion' | 'full';
  /** Render each frame as a <figure> with its caption (photograph sequences). */
  figures: boolean;
  /** Fill the positioned parent (true) or take the photograph's own proportions (false). */
  fill: boolean;
  className?: string;
  /** Things positioned over the photograph (hotspots). */
  children?: ReactNode;
}

type LayerStyle = CSSProperties & Record<'--ar' | '--fx' | '--fy' | '--o' | '--focal', number>;

function layerStyle(media: StageMedia, strength: number, focalDepth: number): LayerStyle {
  return {
    '--ar': media.aspectRatio,
    '--fx': media.focus.x,
    '--fy': media.focus.y,
    '--o': Number(stageOverscan(media.aspectRatio, strength, focalDepth).toFixed(5)),
    '--focal': focalDepth,
  };
}

/**
 * The shared body of `DepthStage` and `PhotoSequence`: the still photographs, the place for the
 * canvas, and the controller that animates them. The markup is the same on every tier (CSS lays
 * it out), so nothing shifts when the page becomes interactive.
 */
export function StageCore({
  frames,
  stops,
  overlap,
  depthBias,
  parallax,
  strength,
  focalDepth,
  drift,
  exposure,
  vignette,
  grain,
  webglOn,
  figures,
  fill,
  className,
  children,
}: StageCoreProps) {
  const { tier, webgl } = useMotion();
  const scene = useScene();
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<(HTMLElement | null)[]>([]);

  // Props arrive from server components as fresh objects on every render; the controller is only
  // rebuilt when what they say changes.
  const configKey = JSON.stringify([
    frames.map((frame) => [frame.id, frame.media, frame.camera, frame.anchor]),
    stops,
    overlap,
    depthBias,
    parallax,
    strength,
    focalDepth,
    drift,
    exposure,
    vignette,
    grain,
  ]);
  const latest = useRef({ frames, stops, drift });
  useEffect(() => {
    latest.current = { frames, stops, drift };
  });

  const useWebgl = webgl && (webglOn === 'motion' || tier === 'full');

  useEffect(() => {
    const root = rootRef.current;
    const canvasHost = hostRef.current;
    if (!root || !canvasHost || tier === 'still') return undefined;
    const current = latest.current;
    const layers = current.frames.map((_, index) => layerRefs.current[index] ?? null);
    if (layers.some((layer) => layer === null)) return undefined;

    const controller = new StageController(
      {
        root,
        canvasHost,
        overlay: overlayRef.current,
        layers: layers.filter((layer): layer is HTMLElement => layer !== null),
        canvasClassName: styles.stageCanvas ?? '',
      },
      {
        frames: current.frames.map((frame) => ({
          item: frame.media,
          camera: frame.camera,
          anchor: frame.anchor,
        })),
        stops: current.stops,
        overlap,
        depthBias,
        parallax,
        strength,
        focalDepth,
        drift: current.drift,
        exposure,
        vignette,
        grain,
        tier,
        webgl: useWebgl,
      },
    );
    const stop = scene?.subscribe((progress) => controller.setProgress(progress));
    return () => {
      stop?.();
      controller.destroy();
    };
    // `configKey` stands for every value read from `latest` and the scalar props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configKey, tier, useWebgl, scene]);

  const first = frames[0];
  const rootStyle = first ? layerStyle(first.media, strength, focalDepth) : undefined;

  return (
    <div
      ref={rootRef}
      className={clsx(
        styles.stage,
        fill ? styles.stageFill : styles.stageFlow,
        frames.length > 1 && styles.stageSequence,
        className,
      )}
      style={rootStyle}
    >
      <div className={styles.stageLayers}>
        {frames.map((frame, index) => {
          const Layer = figures ? 'figure' : 'div';
          return (
            <Layer
              key={`${frame.id}:${index}`}
              ref={(element: HTMLElement | null) => {
                layerRefs.current[index] = element;
              }}
              className={styles.stageLayer}
              style={layerStyle(frame.media, strength, focalDepth)}
            >
              {frame.photo}
              {figures && frame.caption ? (
                <figcaption className={styles.stageLayerCaption}>{frame.caption}</figcaption>
              ) : null}
            </Layer>
          );
        })}
      </div>
      <div ref={hostRef} className={styles.stageCanvasHost} />
      {children ? (
        <div ref={overlayRef} className={styles.stageOverlay}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
