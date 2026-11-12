'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { DoorwayTransition } from './doorway-transition';
import { MotionProvider } from './motion-provider';

const InsideCinemaRoot = createContext(false);

export interface CinemaRootProps {
  children: ReactNode;
  /**
   * Whether the visitor's saved "Reduce motion" choice was found in the cookie
   * (`isReduceCookieValue(cookies().get(MOTION_COOKIE)?.value)`). Optional: it only lets the
   * switch in the footer render in its final position on the server.
   */
  initialReduced?: boolean;
}

/**
 * Mounted once, in the root layout, around the whole page: provides the motion tier to every
 * cinema component and holds the single overlay that plays the doorway transition across a route
 * change. Nesting a second one is harmless: the inner one renders its children and nothing else.
 */
export function CinemaRoot({ children, initialReduced }: CinemaRootProps) {
  const nested = useContext(InsideCinemaRoot);
  if (nested) return children;
  return (
    <InsideCinemaRoot value={true}>
      <MotionProvider initialReduced={initialReduced}>
        {children}
        <DoorwayTransition />
      </MotionProvider>
    </InsideCinemaRoot>
  );
}
