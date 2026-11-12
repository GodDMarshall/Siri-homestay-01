import { Photo } from '@/components/site/photo';
import { Eyebrow, Heading } from '@/components/ui/heading';
import { getMedia } from '@/content/media';
import type { RoomBeat, RoomJourney } from '@/content/rooms';
import { journeyPhotoId } from './journey';
import { doorFrameStyle } from './room-doors';
import styles from './room.module.css';

/** What the small label above the doorway says, by how sure we are whose door it is. */
const DOORWAY_LABEL = {
  likely: 'The doorway',
  unconfirmed: 'A doorway at Siri Homestay',
} as const;

export interface RoomDoorwayProps {
  room: RoomJourney;
  /** The step of the journey that describes the doorway photograph. */
  beat: RoomBeat | undefined;
}

/**
 * The doorway the journey starts from, as a photograph in the sequence. A visitor who came
 * through it in the transition sees it again at rest; one who opened the page directly sees it
 * here for the first time. Either way the content's own note says, once, whether this is known
 * to be the door of this room.
 */
export function RoomDoorway({ room, beat }: RoomDoorwayProps) {
  const doorId = journeyPhotoId(room.doorway.mediaId);
  const headingId = `${room.slug}-doorway`;

  return (
    <section className={`surface-night ${styles.doorway}`} aria-labelledby={headingId}>
      <div className={`shell-wide ${styles.doorwayInner}`}>
        <figure className={styles.doorwayFigure} style={doorFrameStyle(room)}>
          <Photo
            id={doorId}
            sizes="(min-width: 64rem) 50rem, (min-width: 40rem) 80vw, 100vw"
            fit="cover"
            className={styles.doorwayPhoto}
            imgClassName={styles.doorwayImage}
          />
          <figcaption className="site-figure__caption">{getMedia(doorId).caption}</figcaption>
        </figure>
        <div className={styles.doorwayWords}>
          <Eyebrow>{DOORWAY_LABEL[room.doorway.match]}</Eyebrow>
          <Heading level={2} size="lg" id={headingId}>
            {beat?.heading ?? 'The doorway'}
          </Heading>
          <p className={styles.beatText}>{beat?.text ?? room.doorway.caption}</p>
          <p className={styles.note}>{room.doorway.note}</p>
        </div>
      </div>
    </section>
  );
}
