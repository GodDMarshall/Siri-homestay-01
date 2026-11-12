import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface DefinitionItem {
  /** What the value is: "Arriving", "Guests", "Booked through". */
  label: string;
  /** The value. Leave it empty (null, undefined or '') to show the dash for "nothing recorded". */
  value: ReactNode;
  /** A smaller line under the value: a note, a reminder that it is the owner's own record. */
  note?: ReactNode;
}

export interface DefinitionListProps {
  items: readonly DefinitionItem[];
  /** `rows`: label beside value, for a record's details. `columns`: label above value, two or three across. */
  layout?: 'rows' | 'columns';
  className?: string;
}

function isEmpty(value: ReactNode): boolean {
  return value === null || value === undefined || value === '' || value === false;
}

/**
 * The details of one record as labelled lines. An item without a value shows
 * "Not recorded" rather than disappearing, so the owner can see what is missing.
 */
export function DefinitionList({ items, layout = 'rows', className }: DefinitionListProps) {
  return (
    <dl
      className={clsx(
        layout === 'columns'
          ? 'grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3'
          : 'divide-y divide-line',
        className,
      )}
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={
            layout === 'columns'
              ? 'flex min-w-0 flex-col gap-1'
              : 'grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(8rem,14rem)_minmax(0,1fr)] sm:gap-6'
          }
        >
          <dt className="text-2xs font-bold tracking-caps text-ink-muted uppercase sm:pt-1">
            {item.label}
          </dt>
          <dd className="min-w-0 text-base text-ink [overflow-wrap:anywhere]">
            {isEmpty(item.value) ? (
              <span className="text-ink-subtle">Not recorded</span>
            ) : (
              item.value
            )}
            {item.note ? <p className="mt-1 text-xs text-ink-muted">{item.note}</p> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
