import clsx from 'clsx';
import type { ReactNode } from 'react';
import { AskUsBadge } from './ask-us';

export interface StatItem {
  id: string;
  /** The fact itself, short: "4.28 acres". */
  figure: string;
  /** What the figure counts: "Total area". */
  label: string;
}

export interface StatGridProps {
  items: readonly StatItem[];
  /** Names the list for screen readers, e.g. "The estate at a glance". */
  label: string;
  className?: string;
}

/** The estate's numbers as a row of large figures. Takes `estateAtAGlance` from the content as it is. */
export function StatGrid({ items, label, className }: StatGridProps) {
  return (
    <dl className={clsx('site-stats', className)} aria-label={label}>
      {items.map((item) => (
        <div key={item.id} className="site-stats__item ui-stat">
          <dt className="ui-stat__label">{item.label}</dt>
          <dd className="ui-stat__figure">{item.figure}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface FactItem {
  id: string;
  label: string;
  value: ReactNode;
  /** One sentence a guest can read on its own. */
  note?: ReactNode;
  /** 'B' marks something from an older page: it gets the "Ask us" badge. */
  status?: 'A' | 'B';
}

export interface FactListProps {
  items: readonly FactItem[];
  className?: string;
}

/** Facts as label, value and a sentence of explanation. Takes `estateFacts` from the content as it is. */
export function FactList({ items, className }: FactListProps) {
  return (
    <dl className={clsx('site-facts', className)}>
      {items.map((item) => (
        <div key={item.id} className="site-facts__row">
          <dt className="site-facts__label">{item.label}</dt>
          <dd className="site-facts__value">
            <span>{item.value}</span>
            {item.status === 'B' ? <AskUsBadge /> : null}
          </dd>
          {item.note ? <dd className="site-facts__note">{item.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
