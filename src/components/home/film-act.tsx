import clsx from 'clsx';
import type { CSSProperties, ReactNode } from 'react';
import { FilmGrain } from '@/components/cinema/film-grain';
import { Letterbox } from '@/components/cinema/letterbox';
import { ScrollCue } from '@/components/cinema/scroll-cue';
import { ScrollScene } from '@/components/cinema/scroll-scene';
import { Photo } from '@/components/site/photo';
import { getHomeScene, type HomeSceneId } from '@/content/home';
import { getMedia } from '@/content/media';
import type {
  FilmAct as FilmActSpec,
  FilmBeat,
  FilmFrame,
  StillLayout,
  StillPlate,
} from '@/content/scenes';
import { FilmStage } from './film-stage';
import styles from './home.module.css';
import { scenePhotoId } from './photo-id';
import { SceneWords } from './scene-words';

/**
 * `sizes` of a photograph that fills the screen. Held upright, a phone shows a landscape
 * photograph taller than the screen is wide, so it needs more pixels than its width suggests;
 * 115vw lands on the photograph's own size on today's phones without reaching for the enlarged
 * file, which holds no more detail.
 */
const SCREEN_SIZES = '(max-aspect-ratio: 4/5) 115vw, 100vw';
const HALF_SIZES = '(max-aspect-ratio: 4/5) 100vw, 50vw';

const STILL_CLASS: Record<StillLayout, string | undefined> = {
  cover: styles.beatCover,
  split: styles.beatSplit,
  pair: styles.beatPair,
};

type RangeStyle = CSSProperties &
  Record<'--from' | '--to' | '--fade', number> & {
    '--from-upright'?: number;
    '--to-upright'?: number;
    '--bar'?: number;
  };

/** A caption that is there from the start skips its arrival: the value puts it before any scroll. */
const fromValue = (from: number, fade: number): number => (from <= 0 ? -1 : from - fade);
/** A caption that stays to the end never starts to leave. */
const toValue = (to: number): number => (to >= 1 ? 2 : to);

function rangeStyle(from: number, to: number, fade: number): RangeStyle {
  return { '--from': fromValue(from, fade), '--to': toValue(to), '--fade': fade };
}

type FocusStyle = CSSProperties & Record<'--fx' | '--fy', number>;

function Plate({
  plate,
  sizes,
  priority,
  captioned,
}: {
  plate: StillPlate;
  sizes: string;
  priority: boolean;
  /** Show the catalogue caption under the photograph. */
  captioned: boolean;
}) {
  const id = scenePhotoId(plate.mediaId);
  const item = getMedia(id);
  const focus = plate.focus ?? item.focus;
  const style: FocusStyle = { '--fx': focus.x, '--fy': focus.y };
  return (
    <figure className={styles.plate} style={style}>
      <Photo
        id={id}
        sizes={sizes}
        priority={priority}
        fit="cover"
        className={styles.platePhoto}
        imgClassName={styles.plateImage}
      />
      {captioned ? <figcaption className={styles.plateCaption}>{item.caption}</figcaption> : null}
    </figure>
  );
}

/** The catalogue captions of the photographs a beat is seen with, each for its own stretch. */
function creditsOf(act: FilmActSpec, beat: FilmBeat): FilmFrame[] {
  const ids = new Set(beat.still.plates.map((plate) => plate.mediaId));
  return act.stages.flatMap((stage) => stage.frames).filter((frame) => ids.has(frame.mediaId));
}

export interface FilmActProps {
  /** The act as src/content/scenes.ts describes it. */
  act: FilmActSpec;
  /** The act that opens the page: its heading is the h1, its photograph loads first. */
  opening?: boolean;
  /** Where "skip" leads: the section after this act. Needed only when the act is pinned. */
  next?: { id: string; label: string };
  /** Extra content under the words of a scene (phone numbers under the invitation). */
  after?: Partial<Record<HomeSceneId, ReactNode>>;
  /** Extra content beside the words of a scene (the motion switch beside the name). */
  aside?: Partial<Record<HomeSceneId, ReactNode>>;
}

type ActStyle = CSSProperties &
  Record<'--shade-from' | '--shade-to' | '--shade-a' | '--shade-b', number>;

/**
 * One act of the film: a picture that stays on the screen while the visitor scrolls and words
 * that arrive and leave over it.
 *
 * The same markup is three things, and the stylesheet alone decides which:
 *  - where motion runs, the engine's stage fills the screen and the captions are laid over it,
 *    each for its stretch of the scroll;
 *  - on an upright phone the picture takes the upper part of the screen and the words stand on
 *    the dark ground under it;
 *  - with reduced motion or without JavaScript nothing is pinned: each caption becomes a section
 *    of its own with its photograph (the "plates"), and the stage is not shown at all.
 */
export function FilmAct({ act, opening = false, next, after, aside }: FilmActProps) {
  const pinned = act.length.full > 1;
  const firstScene = getHomeScene(act.beats[0]?.scene ?? 'arrival');
  const style: ActStyle = {
    '--shade-from': act.shade.from,
    '--shade-to': act.shade.to,
    '--shade-a': act.shade.strength,
    '--shade-b': act.shade.strengthTo,
  };

  return (
    <ScrollScene
      id={act.id}
      label={firstScene?.heading}
      length={act.length.full}
      liteLength={act.length.lite}
      className={clsx('surface-night', styles.act, pinned ? styles.actPinned : styles.actLoose)}
      stageClassName={styles.actStage}
    >
      {pinned && next ? (
        <a className={styles.skip} href={`#${next.id}`}>
          Skip to the next section: {next.label}
        </a>
      ) : null}

      <div className={styles.film} style={style}>
        <div className={styles.screen}>
          {act.stages.map((stage, index) => {
            const first = stage.frames[0];
            if (!first) return null;
            const picture = (
              <FilmStage stage={stage} sizes={SCREEN_SIZES} priority={opening && index === 0} />
            );
            if (!stage.enter) {
              return (
                <div key={first.mediaId} className={styles.screenBase}>
                  {picture}
                </div>
              );
            }
            const enterStyle: CSSProperties & Record<'--enter-from' | '--enter-to', number> = {
              '--enter-from': stage.enter.from,
              '--enter-to': stage.enter.to,
            };
            return (
              <div key={first.mediaId} className={styles.screenOver} style={enterStyle}>
                {picture}
              </div>
            );
          })}
          <FilmGrain strength={act.grain} />
          {act.letterbox ? (
            <Letterbox
              rest={act.letterbox.rest}
              delayMs={act.letterbox.delayMs}
              durationMs={act.letterbox.durationMs}
            />
          ) : null}
        </div>
        <div className={styles.shade} />
      </div>

      {act.beats.map((beat, index) => {
        const scene = getHomeScene(beat.scene);
        if (!scene) return null;
        const half = beat.still.layout !== 'cover';
        const beatStyle: RangeStyle = {
          ...rangeStyle(beat.from, beat.to, act.fade),
          '--from-upright': fromValue(beat.upright.from, act.fade),
          '--to-upright': toValue(beat.upright.to),
          // The words stand clear of the lower bar.
          '--bar': act.letterbox?.rest ?? 0,
        };
        return (
          <div
            key={`${beat.scene}:${index}`}
            className={clsx(
              styles.beat,
              STILL_CLASS[beat.still.layout],
              opening && index === 0 && styles.beatOpening,
            )}
            style={beatStyle}
            data-scene={beat.scene}
          >
            <div className={styles.beatInner}>
              <div className={styles.plates}>
                {beat.still.plates.map((plate, plateIndex) => (
                  <Plate
                    key={plate.mediaId}
                    plate={plate}
                    sizes={half ? HALF_SIZES : SCREEN_SIZES}
                    priority={opening && index === 0 && plateIndex === 0}
                    captioned={half}
                  />
                ))}
              </div>
              <SceneWords
                scene={scene}
                level={opening && index === 0 ? 1 : 2}
                heading={beat.heading}
                sentences={beat.sentences}
                link={beat.link ? (beat.scene === 'enquire' ? 'primary' : true) : false}
                className={styles.beatWords}
              >
                {beat.heading ? after?.[beat.scene] : null}
              </SceneWords>
              <div className={styles.beatSide}>
                {beat.heading ? aside?.[beat.scene] : null}
                <div className={styles.credits}>
                  {creditsOf(act, beat).map((frame) => (
                    <p
                      key={frame.mediaId}
                      className={styles.credit}
                      style={rangeStyle(frame.caption.from, frame.caption.to, act.fade)}
                    >
                      {getMedia(scenePhotoId(frame.mediaId)).caption}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {opening ? <ScrollCue className={styles.cue} /> : null}
    </ScrollScene>
  );
}
