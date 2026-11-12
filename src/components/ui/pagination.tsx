import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';

export interface PaginationProps {
  /** The current page, counting from 1. */
  page: number;
  pageCount: number;
  /** Builds the address of a page, keeping any filters: (page) => `/admin/enquiries?page=${page}`. */
  hrefFor: (page: number) => string;
  /** Names the navigation when a view has more than one. */
  label?: string;
  className?: string;
}

/** The pages to show: first, last, the current one and its neighbours; `null` marks a gap. */
export function paginationRange(page: number, pageCount: number): Array<number | null> {
  const wanted = new Set<number>([1, pageCount, page - 1, page, page + 1]);
  const pages = [...wanted]
    .filter((candidate) => candidate >= 1 && candidate <= pageCount)
    .sort((a, b) => a - b);
  const range: Array<number | null> = [];
  let previous = 0;
  for (const current of pages) {
    if (current - previous === 2) range.push(previous + 1);
    else if (current - previous > 2) range.push(null);
    range.push(current);
    previous = current;
  }
  return range;
}

/** Links between the pages of a long list. Renders nothing when there is only one page. */
export function Pagination({
  page,
  pageCount,
  hrefFor,
  label = 'Pages',
  className,
}: PaginationProps) {
  if (pageCount <= 1) return null;
  const current = Math.min(Math.max(1, page), pageCount);
  const range = paginationRange(current, pageCount);

  return (
    <nav aria-label={label} className={className}>
      <ul className="ui-pagination">
        <li>
          {current > 1 ? (
            <Link
              className="ui-pagination__item ui-pagination__item--step"
              href={hrefFor(current - 1)}
              rel="prev"
            >
              <ChevronLeft aria-hidden="true" />
              Previous
            </Link>
          ) : (
            <span className="ui-pagination__item ui-pagination__item--step" aria-disabled="true">
              <ChevronLeft aria-hidden="true" />
              Previous
            </span>
          )}
        </li>
        {range.map((item, index) =>
          item === null ? (
            <li key={`gap-${index}`} className="ui-pagination__gap" aria-hidden="true">
              …
            </li>
          ) : (
            <li key={item}>
              {item === current ? (
                <span className="ui-pagination__item" aria-current="page">
                  <span className="sr-only">Page</span> {item}
                </span>
              ) : (
                <Link
                  className="ui-pagination__item"
                  href={hrefFor(item)}
                  aria-label={`Page ${item}`}
                >
                  {item}
                </Link>
              )}
            </li>
          ),
        )}
        <li>
          {current < pageCount ? (
            <Link
              className="ui-pagination__item ui-pagination__item--step"
              href={hrefFor(current + 1)}
              rel="next"
            >
              Next
              <ChevronRight aria-hidden="true" />
            </Link>
          ) : (
            <span className="ui-pagination__item ui-pagination__item--step" aria-disabled="true">
              Next
              <ChevronRight aria-hidden="true" />
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}
