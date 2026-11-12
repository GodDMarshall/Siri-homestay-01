// Pure helpers for the room journeys: no React, no styles. Server components and tests use them.
import { isMediaId, type MediaId } from '@/content/media';
import { roomJourneys, type RoomBeat, type RoomJourney, type RoomSlug } from '@/content/rooms';

/**
 * A catalogue id from the room content as a typed photograph id. The content names photographs
 * as plain strings; an id that is not in the manifest is a mistake in the content and stops the
 * page rather than showing a broken picture.
 */
export function journeyPhotoId(id: string): MediaId {
  if (!isMediaId(id)) {
    throw new Error(`Room content names a photograph that is not in the manifest: "${id}".`);
  }
  return id;
}

/** Address of a room journey page. */
export function roomHref(slug: RoomSlug): string {
  return `/stay/${slug}`;
}

/** Address of the enquiry form with the room the visitor was looking at noted. */
export function roomEnquiryHref(slug: RoomSlug): string {
  return `/enquire?room=${encodeURIComponent(slug)}`;
}

export interface JourneyNeighbours {
  previous: RoomJourney;
  next: RoomJourney;
}

/** The journeys before and after this one, going round: the last leads back to the first. */
export function journeyNeighbours(slug: RoomSlug): JourneyNeighbours {
  const index = roomJourneys.findIndex((room) => room.slug === slug);
  const count = roomJourneys.length;
  const previous = roomJourneys[(index - 1 + count) % count];
  const next = roomJourneys[(index + 1) % count];
  if (index < 0 || !previous || !next) {
    throw new Error(`No room journey is called "${slug}".`);
  }
  return { previous, next };
}

export interface JourneyParts {
  /** The step that shows the doorway photograph. */
  door: RoomBeat | undefined;
  /** The step that shows the focal bed photograph, the hero of the page. */
  bed: RoomBeat | undefined;
  /** The other views of the room, in the order the content gives them. */
  views: RoomBeat[];
  /** The step that shows a bathroom photograph, when the journey has one. */
  bathroom: RoomBeat | undefined;
}

/**
 * Sorts the steps of a journey by the part they play on its page. The page opens on the bed (the
 * doorway transition lands there), so the steps cannot simply be shown in the order written.
 */
export function journeyParts(room: RoomJourney): JourneyParts {
  const parts: JourneyParts = { door: undefined, bed: undefined, views: [], bathroom: undefined };
  for (const beat of room.sequence) {
    if (beat.mediaId === room.doorway.mediaId && !parts.door) parts.door = beat;
    else if (beat.mediaId === room.hero && !parts.bed) parts.bed = beat;
    else if (room.bathroom.mediaIds.includes(beat.mediaId) && !parts.bathroom) {
      parts.bathroom = beat;
    } else parts.views.push(beat);
  }
  return parts;
}

/** "01", "02": the number of a step as the page prints it. */
export function stepNumber(index: number): string {
  return String(index + 1).padStart(2, '0');
}

/** A box inside a photograph, as fractions of its width and height. */
export interface FractionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * The `object-position` (as two fractions) that puts the middle of `subject` at `target` of a
 * frame the photograph covers, as nearly as the photograph allows. A landscape photograph in a
 * portrait frame only slides sideways, and the other way round.
 *
 * @param subject      the thing to keep in view, in the photograph
 * @param photoAspect  width / height of the photograph
 * @param frameAspect  width / height of the frame
 * @param target       where in the frame its middle should sit (fractions; default the centre)
 */
export function coverPosition(
  subject: FractionBox,
  photoAspect: number,
  frameAspect: number,
  target: { x: number; y: number } = { x: 0.5, y: 0.5 },
): { x: number; y: number } {
  const centre = { x: subject.x + subject.w / 2, y: subject.y + subject.h / 2 };
  // Share of the photograph that is visible along each axis.
  const visibleX = Math.min(1, frameAspect / photoAspect);
  const visibleY = Math.min(1, photoAspect / frameAspect);
  const along = (middle: number, visible: number, aim: number): number => {
    const spare = 1 - visible;
    if (spare <= 0) return 0.5;
    return clampUnit((middle - aim * visible) / spare);
  };
  return {
    x: along(centre.x, visibleX, target.x),
    y: along(centre.y, visibleY, target.y),
  };
}

/** A fraction as a CSS percentage with one decimal: 0.0417 becomes "4.2%". */
export function toPercent(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10}%`;
}
