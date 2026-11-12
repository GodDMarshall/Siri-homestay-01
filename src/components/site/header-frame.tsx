'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

/** How far the page must have moved before the header over a hero turns solid. */
const SCROLLED_AFTER_PX = 24;

function subscribeToScroll(onChange: () => void): () => void {
  window.addEventListener('scroll', onChange, { passive: true });
  return () => window.removeEventListener('scroll', onChange);
}

const subscribeToNothing = () => () => {};
const isScrolled = () => window.scrollY > SCROLLED_AFTER_PX;
const neverScrolled = () => false;

export interface HeaderFrameProps {
  className?: string;
  /** False pins the header in its top-of-page state, for previews. */
  scrollAware: boolean;
  children: ReactNode;
}

/** The <header> element. It only adds `data-scrolled` once the page has moved; the styling does the rest. */
export function HeaderFrame({ className, scrollAware, children }: HeaderFrameProps) {
  const scrolled = useSyncExternalStore(
    scrollAware ? subscribeToScroll : subscribeToNothing,
    scrollAware ? isScrolled : neverScrolled,
    neverScrolled,
  );
  return (
    <header className={className} data-scrolled={scrolled ? '' : undefined}>
      {children}
    </header>
  );
}
