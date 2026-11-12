'use client';

import { useLayoutEffect, useRef } from 'react';
import { getDoorwayRequest, subscribeDoorway } from '@/lib/cinema/doorway-store';

/**
 * Lets the hero of a room page know that the visitor is arriving through a doorway.
 *
 * Arriving directly, the title and the shade behind it settle in with a CSS animation as the page
 * opens. Arriving through a door, the overlay hands over to the bare photograph (so nothing
 * changes at the hand-over) and the title rises only once the overlay starts to let go: that
 * moment is when the engine moves focus to the heading, or at the latest when the overlay is gone.
 *
 * Renders nothing visible. It marks the nearest ancestor carrying `data-room-hero`.
 */
export function HeroSettle() {
  const markerRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const hero = markerRef.current?.closest<HTMLElement>('[data-room-hero]');
    if (!hero || !getDoorwayRequest()) return undefined;

    hero.dataset.arrival = 'door';
    const settle = () => {
      hero.dataset.arrival = 'in';
    };
    hero.addEventListener('focusin', settle);
    const stopWatching = subscribeDoorway(() => {
      if (!getDoorwayRequest()) settle();
    });
    return () => {
      hero.removeEventListener('focusin', settle);
      stopWatching();
      delete hero.dataset.arrival;
    };
  }, []);

  return <span ref={markerRef} hidden />;
}
