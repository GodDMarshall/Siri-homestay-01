import { Eyebrow, Heading } from '@/components/ui/heading';
import { photographyNote, villasOverview, type RoomJourney } from '@/content/rooms';
import { FeatureList } from './feature-list';
import styles from './room.module.css';

export interface RoomDetailsProps {
  room: RoomJourney;
}

/**
 * What the room has, limited to what its photographs show, followed by the two things a visitor
 * should know about those photographs: how sure we are that they show one room, and their date.
 */
export function RoomDetails({ room }: RoomDetailsProps) {
  const headingId = `${room.slug}-details`;
  const aboutId = `${room.slug}-about-photographs`;

  return (
    <section className={styles.details} id="details" aria-labelledby={headingId}>
      <div className={`shell ${styles.detailsInner}`}>
        <div className={styles.detailsIntro}>
          <Eyebrow>Seen in the photographs</Eyebrow>
          <Heading level={2} size="lg" id={headingId}>
            What this room has
          </Heading>
          <p className={styles.bodyText}>{villasOverview.photographed.intro}</p>
        </div>
        <FeatureList features={room.features} />
        <aside className={styles.about} aria-labelledby={aboutId}>
          <p className={styles.aboutTitle} id={aboutId}>
            About these photographs
          </p>
          <p>{room.verification.note}</p>
          <p>{photographyNote}</p>
        </aside>
      </div>
    </section>
  );
}
