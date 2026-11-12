'use client';

import { useEffect, useState } from 'react';
import styles from './home.module.css';

export interface RailChapter {
  /** Id of the page section the chapter starts at. */
  id: string;
  label: string;
}

export interface SceneRailProps {
  chapters: readonly RailChapter[];
}

/**
 * The chapters of the homepage as a short column of links at the edge of a wide screen. The one
 * on screen is marked (`aria-current`), so a visitor always knows how far through the film they
 * are and can step to any part of it. It watches the sections with one IntersectionObserver:
 * nothing runs while the page is at rest.
 */
export function SceneRail({ chapters }: SceneRailProps) {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const sections = chapters
      .map((chapter) => document.getElementById(chapter.id))
      .filter((section): section is HTMLElement => section !== null);
    if (sections.length === 0) return undefined;
    const onScreen = new Set<string>();
    // A section is "the one on screen" while it crosses the middle line of the window.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) onScreen.add(entry.target.id);
          else onScreen.delete(entry.target.id);
        }
        const first = sections.find((section) => onScreen.has(section.id));
        setCurrent(first ? first.id : null);
      },
      { rootMargin: '-50% 0px -50% 0px' },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, [chapters]);

  return (
    <nav className={styles.rail} aria-label="On this page">
      <ul className={styles.railList}>
        {chapters.map((chapter) => (
          <li key={chapter.id}>
            <a
              className={styles.railLink}
              href={`#${chapter.id}`}
              aria-current={current === chapter.id ? 'true' : undefined}
            >
              <span className={styles.railTick} aria-hidden="true" />
              <span className={styles.railLabel}>{chapter.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
