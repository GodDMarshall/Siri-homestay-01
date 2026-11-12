'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { MediaVariant, Region } from '@/content/media.types';
import { STAGE_LIMITS } from '@/lib/cinema/camera';
import type { DoorLight } from '@/lib/cinema/door-camera';
import { measureImageBitmap, startDoorway } from '@/lib/cinema/doorway-store';
import { rectFrom, type Point } from '@/lib/cinema/geometry';
import { chooseVariant } from '@/lib/cinema/variants';
import { useMotion } from './motion-provider';

export interface DoorLinkDoor {
  id: string;
  aspect: number;
  focus: Point;
  region: Region;
  webp: readonly MediaVariant[];
  light: DoorLight;
}

export interface DoorLinkRoom {
  id: string;
  aspect: number;
  focus: Point;
  webp: readonly MediaVariant[];
}

export interface DoorLinkClientProps {
  href: string;
  door: DoorLinkDoor;
  room: DoorLinkRoom;
  className?: string;
  originId?: string;
  label?: string;
  children: ReactNode;
}

/** Images already asked for, kept so the browser does not drop them before they are shown. */
const warmedImages = new Map<string, HTMLImageElement>();

function warmImage(src: string, priority: 'high' | 'low'): void {
  if (warmedImages.has(src)) return;
  const image = new Image();
  image.decoding = 'async';
  image.fetchPriority = priority;
  image.src = src;
  warmedImages.set(src, image);
}

function savesData(): boolean {
  const connection: unknown = Reflect.get(navigator, 'connection');
  return (
    typeof connection === 'object' &&
    connection !== null &&
    'saveData' in connection &&
    connection.saveData === true
  );
}

function showsPhotograph(image: HTMLImageElement, id: string): boolean {
  const source = image.currentSrc || image.src;
  if (!source) return false;
  try {
    return new URL(source, window.location.href).pathname.startsWith(`/media/${id}/`);
  } catch {
    return false;
  }
}

/** The browser half of `DoorLink`; use that component, which fills in the photograph data. */
export function DoorLinkClient({
  href,
  door,
  room,
  className,
  originId,
  label,
  children,
}: DoorLinkClientProps) {
  const router = useRouter();
  const { tier, ready } = useMotion();
  const linkRef = useRef<HTMLAnchorElement>(null);

  /** The files the overlay will show, sized for this screen and tier. */
  const sources = useCallback(() => {
    const limits = STAGE_LIMITS[tier === 'full' ? 'full' : 'lite'];
    const ratio = Math.min(window.devicePixelRatio || 1, limits.dpr);
    return {
      // The camera ends several times closer than full-screen: take the largest file allowed.
      door: chooseVariant(door.webp, limits.maxTextureWidth, limits.maxTextureWidth).src,
      room: chooseVariant(room.webp, window.innerWidth * ratio, limits.maxTextureWidth).src,
    };
  }, [door.webp, room.webp, tier]);

  const warm = useCallback(
    (priority: 'high' | 'low') => {
      if (tier === 'still') return;
      router.prefetch(href);
      if (savesData()) return;
      const files = sources();
      warmImage(files.door, priority);
      warmImage(files.room, priority);
    },
    [href, router, sources, tier],
  );

  // The route is prefetched as soon as the card is on screen; on desktop the two photographs
  // follow at low priority, on phones they wait for a touch.
  useEffect(() => {
    const link = linkRef.current;
    if (!link || !ready || tier === 'still') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        if (tier === 'full') warm('low');
        else router.prefetch(href);
      },
      { rootMargin: '10% 0px 10% 0px' },
    );
    observer.observe(link);
    return () => observer.disconnect();
  }, [href, ready, router, tier, warm]);

  const begin = (): boolean => {
    const link = linkRef.current;
    if (!link || tier === 'still' || typeof link.animate !== 'function') return false;
    const origin = (originId ? document.getElementById(originId) : null) ?? link;
    const image = origin instanceof HTMLImageElement ? origin : origin.querySelector('img');
    const box = rectFrom((image ?? origin).getBoundingClientRect());
    const onScreen =
      box.width > 8 &&
      box.height > 8 &&
      box.x < window.innerWidth &&
      box.y < window.innerHeight &&
      box.x + box.width > 0 &&
      box.y + box.height > 0;
    if (!onScreen) return false;
    const sameImage = image !== null && showsPhotograph(image, door.id);
    const files = sources();
    return startDoorway({
      href,
      tier: tier === 'full' ? 'full' : 'lite',
      light: door.light,
      originBox: box,
      originBitmap: sameImage && image ? measureImageBitmap(image) : null,
      originSrc: sameImage && image ? image.currentSrc || image.src : null,
      door: { src: files.door, aspect: door.aspect, focus: door.focus, region: door.region },
      room: {
        src: files.room,
        aspect: room.aspect,
        focus: room.focus,
      },
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    // The card behaves like a button as well as a link: Space activates it too.
    if (event.key !== ' ' || event.repeat || event.target !== event.currentTarget) return;
    event.preventDefault();
    event.currentTarget.click();
  };

  return (
    <Link
      ref={linkRef}
      href={href}
      prefetch
      className={className}
      aria-label={label}
      data-door-link=""
      onNavigate={(event) => {
        // Only reached for an ordinary click or key press: the framework has already left
        // modified and middle clicks to the browser. If the overlay takes over, it changes the
        // route itself once the old page is hidden.
        if (begin()) event.preventDefault();
      }}
      onPointerEnter={() => warm('high')}
      onTouchStart={() => warm('high')}
      onFocus={() => warm('high')}
      onKeyDown={onKeyDown}
    >
      {children}
    </Link>
  );
}
