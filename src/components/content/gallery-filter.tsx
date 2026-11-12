import Link from 'next/link';
import { type TagFilter, type TagFilterSet } from './gallery';
import styles from './gallery.module.css';

function FilterLink({ filter }: { filter: TagFilter }) {
  return (
    <Link
      href={filter.href}
      // The filter changes what is listed below; the visitor stays where they are.
      scroll={false}
      // Sixteen links to the same page: fetched when followed, not ahead of time.
      prefetch={false}
      className="ui-tag"
      aria-current={filter.current ? 'true' : undefined}
    >
      {filter.label}
      <span className={styles.filterCount}>
        {filter.count}
        <span className="sr-only"> {filter.count === 1 ? 'photograph' : 'photographs'}</span>
      </span>
    </Link>
  );
}

export interface GalleryFilterProps {
  filters: TagFilterSet;
  /** What is showing, as one sentence. It is announced when the filter changes. */
  summary: string;
}

/**
 * The gallery's filter: plain links with a `?tag=` query, so the page that comes back
 * from the server is already filtered and nothing here needs scripting.
 */
export function GalleryFilter({ filters, summary }: GalleryFilterProps) {
  return (
    <nav aria-label="Filter photographs" className={styles.filters}>
      <div className={styles.filterGroup}>
        <p className={styles.filterLabel} id="gallery-filter-subject">
          Subject
        </p>
        <ul className={styles.filterList} aria-labelledby="gallery-filter-subject">
          <li>
            <FilterLink filter={filters.all} />
          </li>
          {filters.subjects.map((filter) => (
            <li key={filter.label}>
              <FilterLink filter={filter} />
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.filterGroup}>
        <p className={styles.filterLabel} id="gallery-filter-light">
          Light
        </p>
        <ul className={styles.filterList} aria-labelledby="gallery-filter-light">
          {filters.light.map((filter) => (
            <li key={filter.label}>
              <FilterLink filter={filter} />
            </li>
          ))}
        </ul>
      </div>
      <p role="status" className="text-sm text-ink-muted">
        {summary}
      </p>
    </nav>
  );
}
