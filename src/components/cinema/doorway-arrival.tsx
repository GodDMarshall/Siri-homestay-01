'use client';

import { useEffect, useRef } from 'react';
import { announceArrival } from '@/lib/cinema/doorway-store';

export interface DoorwayArrivalProps {
  /**
   * Catalogue id of the hero photograph. It is only used to notice a change when one room page
   * replaces another without this component being remounted.
   */
  photo?: string;
}

/**
 * Tells the doorway transition that the room page has rendered, and where its hero photograph is,
 * so the overlay can settle exactly onto it and dissolve.
 *
 * Put it inside the element that holds the hero photograph (the nearest ancestor carrying
 * `data-doorway-hero`, or else its parent, is measured). It renders nothing visible and does
 * nothing when the page was reached in any other way.
 */
export function DoorwayArrival({ photo }: DoorwayArrivalProps) {
  const markerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const marker = markerRef.current;
    const hero = marker?.closest('[data-doorway-hero]') ?? marker?.parentElement;
    if (!hero) return undefined;
    return announceArrival(hero);
  }, [photo]);

  return <span ref={markerRef} hidden data-doorway-arrival="" />;
}
