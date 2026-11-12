import clsx from 'clsx';
import { PhotoFigure } from '@/components/site/photo-figure';
import { Heading } from '@/components/ui/heading';
import type { RoomBeat, RoomJourney } from '@/content/rooms';
import { journeyPhotoId } from './journey';
import styles from './room.module.css';

export interface RoomBathroomProps {
  room: RoomJourney;
  /** The step of the journey that shows a bathroom photograph, when there is one. */
  beat: RoomBeat | undefined;
}

/**
 * What is known about the bathroom, in the content's own words and with its own caveat. A journey
 * may have no bathroom photograph at all (the Garden Room): the section is then words only.
 */
export function RoomBathroom({ room, beat }: RoomBathroomProps) {
  const { bathroom } = room;
  const ids = bathroom.mediaIds.map(journeyPhotoId);
  const headingId = `${room.slug}-bathroom`;
  const pair = ids.length > 1;

  return (
    <section className="section-y" aria-labelledby={headingId}>
      <div className={clsx('shell', styles.bathroom, ids.length === 0 && styles.bathroomWordsOnly)}>
        <div className={styles.bathroomWords}>
          <Heading level={2} size="lg" id={headingId}>
            {beat?.heading ?? 'The bathroom'}
          </Heading>
          <p className={styles.bodyText}>{bathroom.text}</p>
          {bathroom.note ? <p className={styles.note}>{bathroom.note}</p> : null}
        </div>
        {ids.length > 0 ? (
          <div className={clsx(styles.bathroomPhotos, pair && styles.bathroomPair)}>
            {ids.map((id) => (
              <PhotoFigure
                key={id}
                id={id}
                sizes={pair ? '(min-width: 64rem) 20rem, 46vw' : '(min-width: 64rem) 40rem, 100vw'}
              />
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
