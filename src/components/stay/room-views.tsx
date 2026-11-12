import type { CSSProperties } from 'react';
import { DepthStage } from '@/components/cinema/depth-stage';
import { ScrollScene } from '@/components/cinema/scroll-scene';
import { Heading } from '@/components/ui/heading';
import { getMedia } from '@/content/media';
import type { RoomBeat } from '@/content/rooms';
import { journeyPhotoId } from './journey';
import { viewMove } from './room-scenes';
import styles from './room.module.css';
import { VIEW_FRAME_ATTRIBUTE, viewTimings, type ViewTiming } from './timing';
import { ViewSwitch } from './view-switch';

type ViewStyle = CSSProperties &
  Record<
    | '--picture-from'
    | '--picture-span'
    | '--words-from'
    | '--words-span'
    | '--words-gone'
    | '--words-leave',
    number
  >;

/** The timings of one view as the stylesheet reads them. */
function viewStyle(timing: ViewTiming): ViewStyle {
  return {
    '--picture-from': timing.pictureFrom,
    '--picture-span': timing.pictureIn - timing.pictureFrom,
    '--words-from': timing.wordsFrom,
    '--words-span': timing.wordsIn - timing.wordsFrom,
    '--words-gone': timing.wordsGone,
    '--words-leave': timing.wordsGone - timing.wordsOut,
  };
}

export interface RoomViewsProps {
  /** The other views of the room, in the order they are shown. May be empty. */
  views: readonly RoomBeat[];
}

/**
 * The room unfolds: its other photographs, one after another in a single pinned frame, each with
 * the camera drifting across it while its own words stand beside it. The words are never on the
 * photograph, so no bright window sits behind them.
 *
 * In the document every view is a photograph followed by its heading and text, which is how the
 * page reads where nothing is pinned (reduced motion, no JavaScript) and to a screen reader.
 */
export function RoomViews({ views }: RoomViewsProps) {
  if (views.length === 0) return null;
  const timings = viewTimings(views.length);
  // One idea needs about two screens; each further view adds a little under one.
  const length = 2.1 + 0.85 * (views.length - 1);

  return (
    <ScrollScene
      length={length}
      className={`surface-night ${styles.viewsScene}`}
      stageClassName={styles.viewsStage}
    >
      <div className={styles.views}>
        {views.map((beat, index) => {
          const timing = timings[index];
          if (!timing) return null;
          const id = journeyPhotoId(beat.mediaId);
          const move = viewMove(beat.mediaId, timing);
          return (
            <div key={beat.id} className={styles.view} style={viewStyle(timing)}>
              <figure className={styles.viewFigure}>
                <div className={styles.viewFrame} {...{ [VIEW_FRAME_ATTRIBUTE]: '' }}>
                  <DepthStage
                    id={id}
                    sizes="(max-aspect-ratio: 1/1) 100vw, 60vw"
                    camera={move.camera}
                    anchor={move.anchor}
                    strength={move.strength}
                    className={styles.stageFit}
                  />
                </div>
                <figcaption className={styles.viewCaption}>{getMedia(id).caption}</figcaption>
              </figure>
              <div className={styles.viewWords}>
                {views.length > 1 ? (
                  <p className={styles.viewCount}>
                    View {index + 1} of {views.length}
                  </p>
                ) : null}
                <Heading level={2} size="md" className={styles.viewHeading}>
                  {beat.heading}
                </Heading>
                <p className={styles.beatText}>{beat.text}</p>
              </div>
            </div>
          );
        })}
        {views.length > 1 ? <div className={styles.viewsRule} aria-hidden="true" /> : null}
        <ViewSwitch timings={timings} />
      </div>
    </ScrollScene>
  );
}
