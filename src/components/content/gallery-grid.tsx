import type { CSSProperties } from 'react';
import { Photo } from '@/components/site/photo';
import { Heading } from '@/components/ui/heading';
import { isMediaId } from '@/content/media';
import { photographCount, type GalleryGroup } from './gallery';
import styles from './gallery.module.css';
import { SLIDE_ATTRIBUTE } from './lightbox-model';

/** Three thumbnails to a row on a desktop, two on a tablet, one on a phone. */
const THUMBNAIL_SIZES = '(min-width: 64rem) 34vw, (min-width: 37.5rem) 50vw, 100vw';

/** The first row is in view when the page opens: those load at once, the rest as they come near. */
const EAGER_THUMBNAILS = 3;

export interface GalleryGridProps {
  groups: readonly GalleryGroup[];
}

/**
 * The thumbnails, group by group. Each is a link to the photograph's largest JPEG,
 * which is where it leads without scripting; the lightbox takes the click over when
 * it can. Every thumbnail keeps its caption in view.
 */
export function GalleryGrid({ groups }: GalleryGridProps) {
  return (
    <div className="grid gap-14 lg:gap-20">
      {groups.map((group, groupIndex) => {
        const headingId = `gallery-${group.id}`;
        return (
          <section key={group.id} aria-labelledby={headingId}>
            <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-line pb-4">
              <Heading level={2} size="md" id={headingId}>
                {group.heading}
              </Heading>
              <p className="text-sm text-ink-muted">{photographCount(group.items.length)}</p>
            </div>
            <ul className={styles.grid}>
              {group.items.map((item, index) =>
                isMediaId(item.id) ? (
                  <li
                    key={item.id}
                    className={styles.item}
                    style={{ '--ratio': item.aspectRatio } as CSSProperties}
                  >
                    <figure>
                      <a
                        href={item.jpeg.src}
                        className={styles.thumb}
                        {...{ [SLIDE_ATTRIBUTE]: item.id }}
                      >
                        <span className="sr-only">View larger: </span>
                        <Photo
                          id={item.id}
                          sizes={THUMBNAIL_SIZES}
                          priority={groupIndex === 0 && index < EAGER_THUMBNAILS}
                        />
                      </a>
                      <figcaption className={styles.thumbCaption}>{item.caption}</figcaption>
                    </figure>
                  </li>
                ) : null,
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
