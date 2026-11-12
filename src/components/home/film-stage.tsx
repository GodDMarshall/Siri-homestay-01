import { stageMedia, stagePhoto } from '@/components/cinema/depth-stage';
import { StageCore } from '@/components/cinema/stage-core';
import type { FilmStage as FilmStageSpec } from '@/content/scenes';
import { scenePhotoId } from './photo-id';

export interface FilmStageProps {
  /** One stage of an act from src/content/scenes.ts. */
  stage: FilmStageSpec;
  /** `sizes` of the still photographs under the canvas. */
  sizes: string;
  /** The first photograph of the page: it loads at once. */
  priority?: boolean;
  className?: string;
}

/**
 * A stage of the homepage film, drawn by the motion engine from the scene data: one photograph
 * with depth, or several dissolving into each other.
 *
 * It differs from the engine's `DepthStage` and `PhotoSequence` in two ways the homepage needs,
 * and so sits on the body the two share (`StageCore`): a photograph can be cropped around a focus
 * point chosen for this scene instead of the catalogue's (a phone held upright shows a third of a
 * landscape photograph, and which third matters), and a sequence can open with a slow drift. The
 * stylesheet gives the still photograph the same focus (see `.screen img` in home.module.css),
 * so the picture the server sends is already the one the canvas takes over.
 */
export function FilmStage({ stage, sizes, priority = false, className }: FilmStageProps) {
  return (
    <StageCore
      frames={stage.frames.map((frame, index) => {
        const id = scenePhotoId(frame.mediaId);
        const media = stageMedia(id);
        return {
          id,
          media: frame.focus ? { ...media, focus: frame.focus } : media,
          photo: stagePhoto(id, sizes, priority && index === 0),
          camera: frame.camera,
          anchor: frame.anchor,
        };
      })}
      stops={stage.frames.map((frame) => frame.at)}
      overlap={stage.overlap}
      depthBias={stage.depthBias}
      parallax={stage.parallax}
      strength={stage.strength}
      focalDepth={stage.focalDepth}
      drift={stage.drift}
      exposure={0}
      vignette={stage.vignette}
      grain={0}
      webglOn={stage.webgl}
      figures={false}
      fill
      className={className}
    />
  );
}
