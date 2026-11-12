import Link from 'next/link';
import type { ReactNode } from 'react';
import { getMedia, type MediaId } from '@/content/media';
import { DoorLinkClient } from './door-link-client';

export interface DoorLinkProps {
  /** Address of the room page. */
  href: string;
  /** Catalogue id of the doorway photograph the journey passes through. */
  doorId: MediaId;
  /** Name of the door opening among that photograph's regions. Default "door". */
  region?: string;
  /** Catalogue id of the photograph the room page shows as its hero (the bed). */
  heroId: MediaId;
  /**
   * The clickable card. If it contains an image of the doorway photograph (a `Photo` with the
   * same id), the journey starts from exactly that image.
   */
  children: ReactNode;
  className?: string;
  /**
   * `id` of another element to start from instead of the link itself, e.g. the full-screen
   * photograph a hotspot sits on.
   */
  originId?: string;
  /** Accessible name, when the card's own text is not enough. */
  label?: string;
}

/**
 * A link to a room page that takes the visitor there through a doorway: the doorway photograph
 * grows from the card, the camera walks to the door, the room's bed photograph appears through
 * the opening and settles onto the hero of the room page (which must render `DoorwayArrival`).
 *
 * It is always a real link: without JavaScript, with a modified or middle click, on the `still`
 * tier and whenever the transition cannot start, it navigates like any other.
 */
export function DoorLink({
  href,
  doorId,
  region = 'door',
  heroId,
  children,
  className,
  originId,
  label,
}: DoorLinkProps) {
  const door = getMedia(doorId);
  const hero = getMedia(heroId);
  const opening = door.regions?.[region];

  if (!opening) {
    // Without a measured opening there is nothing to walk through: an ordinary link.
    return (
      <Link href={href} className={className} aria-label={label}>
        {children}
      </Link>
    );
  }

  return (
    <DoorLinkClient
      href={href}
      className={className}
      originId={originId}
      label={label}
      door={{
        id: door.id,
        aspect: door.aspectRatio,
        focus: door.focus,
        region: opening,
        webp: door.webp,
        // After dark the visitor walks from the night into a lit room, not out of daylight.
        light: door.tags.includes('night') || door.tags.includes('dusk') ? 'night' : 'day',
      }}
      room={{
        id: hero.id,
        aspect: hero.aspectRatio,
        focus: hero.focus,
        webp: hero.webp,
      }}
    >
      {children}
    </DoorLinkClient>
  );
}
