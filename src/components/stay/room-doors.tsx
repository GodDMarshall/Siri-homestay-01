import clsx from 'clsx';
import type { CSSProperties } from 'react';
import { DoorLink } from '@/components/cinema/door-link';
import { Photo } from '@/components/site/photo';
import { getMedia } from '@/content/media';
import { roomJourneys, type RoomJourney } from '@/content/rooms';
import { coverPosition, journeyPhotoId, roomHref, stepNumber, toPercent } from './journey';
import styles from './room-doors.module.css';

/** Proportions of the doorway frame on a card (width / height); the stylesheet uses the same. */
const DOOR_FRAME_ASPECT = 4 / 5;
/** Where in the frame the door opening should stand: a little left of the middle. */
const DOOR_TARGET = { x: 0.38, y: 0.5 };

type DoorFrameStyle = CSSProperties & Record<'--door-x' | '--door-y', string>;

/** Crops a doorway photograph so that its measured door opening stands in a 4:5 frame. */
export function doorFrameStyle(room: RoomJourney): DoorFrameStyle {
  const photo = getMedia(journeyPhotoId(room.doorway.mediaId));
  const opening = photo.regions?.[room.doorway.region];
  const position = opening
    ? coverPosition(opening, photo.aspectRatio, DOOR_FRAME_ASPECT, DOOR_TARGET)
    : photo.focus;
  return { '--door-x': toPercent(position.x), '--door-y': toPercent(position.y) };
}

export interface DoorCardProps {
  room: RoomJourney;
  /** The small line above the title: a number in a set of doors, or "Next journey". */
  overline: string;
  /** Hide the overline from assistive technology when it is only a count. */
  overlineDecorative?: boolean;
  headingLevel: 2 | 3;
  /**
   * `upright` (default): the doorway above its words, lying down beside them on a phone.
   * `lying`: always beside them, for a short list of doors rather than a row of three.
   */
  layout?: 'upright' | 'lying';
}

/**
 * One journey as a door to walk through: the doorway photograph, the working title, one line from
 * the content and a "Step inside" cue. The whole card is a single `DoorLink`: an ordinary link
 * without JavaScript and on the still tier, the doorway transition everywhere else.
 */
export function DoorCard({
  room,
  overline,
  overlineDecorative = false,
  headingLevel,
  layout = 'upright',
}: DoorCardProps) {
  const Title = `h${headingLevel}` as const;
  const doorId = journeyPhotoId(room.doorway.mediaId);

  return (
    <DoorLink
      href={roomHref(room.slug)}
      doorId={doorId}
      region={room.doorway.region}
      heroId={journeyPhotoId(room.hero)}
      className={clsx(styles.door, layout === 'lying' && styles.lying)}
    >
      <span className={styles.frame} style={doorFrameStyle(room)}>
        <Photo
          id={doorId}
          sizes={
            layout === 'lying' ? '24rem' : '(min-width: 76rem) 36rem, (min-width: 48rem) 48vw, 72vw'
          }
          fit="cover"
          className={styles.photo}
          imgClassName={styles.image}
        />
      </span>
      <div className={styles.text}>
        <p className={styles.overline} aria-hidden={overlineDecorative ? 'true' : undefined}>
          {overline}
        </p>
        <Title className={styles.title}>{room.title}</Title>
        <p className={styles.kicker}>{room.kicker}</p>
        <p className={styles.cue}>
          Step inside
          <svg
            className={styles.arrow}
            viewBox="0 0 24 12"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M0 6h22m-5-5 5 5-5 5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </p>
      </div>
    </DoorLink>
  );
}

export interface RoomDoorsProps {
  /** Level of each card's title in the outline of the page that shows the doors. */
  headingLevel?: 2 | 3;
}

/**
 * The three room journeys as doors, side by side from a tablet up and one under another on a
 * phone. The group brings its own layout and takes its colours from the surface it stands on.
 */
export function RoomDoors({ headingLevel = 3 }: RoomDoorsProps) {
  return (
    <ul className={styles.doors} role="list">
      {roomJourneys.map((room, index) => (
        <li key={room.slug} className={styles.item}>
          <DoorCard
            room={room}
            overline={stepNumber(index)}
            overlineDecorative
            headingLevel={headingLevel}
          />
        </li>
      ))}
    </ul>
  );
}
