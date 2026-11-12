import { DepthStage } from '@/components/cinema/depth-stage';
import { DoorwayArrival } from '@/components/cinema/doorway-arrival';
import { FilmGrain } from '@/components/cinema/film-grain';
import { ScrollCue } from '@/components/cinema/scroll-cue';
import { ScrollScene } from '@/components/cinema/scroll-scene';
import { Breadcrumbs, type Crumb } from '@/components/ui/breadcrumbs';
import { Eyebrow, Heading } from '@/components/ui/heading';
import type { RoomBeat, RoomJourney } from '@/content/rooms';
import { HeroSettle } from './hero-settle';
import { journeyPhotoId } from './journey';
import { bedMove } from './room-scenes';
import styles from './room.module.css';

export interface RoomHeroProps {
  room: RoomJourney;
  /** The step of the journey that describes the bed photograph. */
  bed: RoomBeat | undefined;
  breadcrumbs: readonly Crumb[];
}

/**
 * The opening of a room journey: the bed photograph, held. This is the frame the doorway
 * transition lands on, so the photograph is at rest when the page opens; the title settles over
 * it, and as the visitor scrolls the camera closes on the bed and the words about it arrive.
 *
 * Wide screens show the photograph edge to edge with the words on a shade in its darker corner.
 * Upright screens keep the photograph in a frame at the top and set the words under it, so a
 * landscape photograph is never cut down to a sliver and no word sits on a bright window.
 */
export function RoomHero({ room, bed, breadcrumbs }: RoomHeroProps) {
  const heroId = journeyPhotoId(room.hero);
  const move = bedMove(room.hero);

  return (
    <ScrollScene
      length={2.3}
      liteLength={1.9}
      className={`surface-night ${styles.heroScene}`}
      stageClassName={styles.heroStage}
    >
      <div className={styles.heroPicture} data-room-hero="">
        <div className={styles.heroFrame} data-doorway-hero="">
          <DepthStage
            id={heroId}
            sizes="(max-aspect-ratio: 1/1) 90vw, 92vw"
            priority
            camera={move.camera}
            anchor={move.anchor}
            strength={move.strength}
            className={styles.stageFit}
          />
          <DoorwayArrival photo={heroId} />
          <FilmGrain strength={0.07} />
        </div>
        <div className={styles.heroGrade} aria-hidden="true">
          <div className={styles.heroVignette} />
          <div className={styles.heroBars} />
        </div>
        <header className={styles.heroTitle}>
          <div className={styles.heroTitleInner}>
            <Breadcrumbs items={breadcrumbs} className={styles.heroCrumbs} />
            <Eyebrow>Room journey</Eyebrow>
            <Heading level={1} size="xl" id={`${room.slug}-title`} className={styles.heroHeading}>
              {room.title}
            </Heading>
            <p className={styles.heroKicker}>{room.kicker}</p>
          </div>
        </header>
        <HeroSettle />
      </div>
      {bed ? (
        <div className={styles.heroBeat}>
          <Heading level={2} size="md" className={styles.heroBeatHeading}>
            {bed.heading}
          </Heading>
          <p className={styles.beatText}>{bed.text}</p>
        </div>
      ) : null}
      <ScrollCue className={styles.heroCue} />
    </ScrollScene>
  );
}
