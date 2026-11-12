import Link from 'next/link';
import { Photo } from '@/components/site/photo';
import { Eyebrow } from '@/components/ui/heading';
import { isMediaId } from '@/content/media';
import { roomEnquiryNote, type RoomJourney } from '@/content/rooms';
import { ENQUIRE_PATH } from '@/lib/enquiry/constants';
import styles from './booking.module.css';

/**
 * Shown above the form to a visitor who came from a room journey: which room
 * they were looking at, and that it is a note for us, not a promise of a villa.
 */
export function RoomNote({ room }: { room: RoomJourney }) {
  return (
    <div className={styles.room} role="group" aria-labelledby="enquiry-room-title">
      {isMediaId(room.hero) ? (
        <Photo
          id={room.hero}
          sizes="(min-width: 36rem) 11rem, 100vw"
          fit="cover"
          focus
          className={styles.roomPhoto}
        />
      ) : null}
      <div className={styles.roomText}>
        <Eyebrow plain>The room you were looking at</Eyebrow>
        <p className={styles.roomTitle} id="enquiry-room-title">
          {room.title}
        </p>
        <p className={styles.roomNote}>
          The photographs show one of the rooms at the homestay, not a particular villa.{' '}
          {roomEnquiryNote}
        </p>
        <p className={styles.roomLinks}>
          <Link href={`/stay/${room.slug}`}>Back to {room.title}</Link>
          <Link href={ENQUIRE_PATH}>Enquire without naming a room</Link>
        </p>
      </div>
    </div>
  );
}
