import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Eyebrow, Heading } from '@/components/ui/heading';
import type { RoomJourney } from '@/content/rooms';
import { journeyNeighbours } from './journey';
import { DoorCard } from './room-doors';
import styles from './room.module.css';

export interface RoomOnwardProps {
  room: RoomJourney;
}

/** The way on from a room journey: the journey before, the journey after, and back to all five villas. */
export function RoomOnward({ room }: RoomOnwardProps) {
  const { previous, next } = journeyNeighbours(room.slug);
  const headingId = `${room.slug}-onward`;

  return (
    <nav className={`surface-night ${styles.onward}`} aria-labelledby={headingId}>
      <div className="shell">
        <div className={styles.onwardHead}>
          <div className="flex flex-col items-start gap-4">
            <Eyebrow>Next</Eyebrow>
            <Heading level={2} size="md" id={headingId}>
              Two more doors
            </Heading>
          </div>
          <Link href="/stay" className={styles.onwardBack}>
            <ArrowLeft aria-hidden="true" />
            All five villas
          </Link>
        </div>
        <ul className={styles.onwardDoors} role="list">
          <li>
            <DoorCard room={previous} overline="Previous journey" headingLevel={3} layout="lying" />
          </li>
          <li>
            <DoorCard room={next} overline="Next journey" headingLevel={3} layout="lying" />
          </li>
        </ul>
      </div>
    </nav>
  );
}
