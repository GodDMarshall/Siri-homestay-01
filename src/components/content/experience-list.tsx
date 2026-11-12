import clsx from 'clsx';
import type { ReactNode } from 'react';
import { AskUsBadge } from '@/components/site/ask-us';
import { Heading } from '@/components/ui/heading';
import { askUsLabel, type ExperienceItem } from '@/content/experiences';

export interface ExperienceEntryProps {
  item: ExperienceItem;
  /** Something that belongs under the text, such as a link to a related page. */
  children?: ReactNode;
  as?: 'li' | 'div';
  className?: string;
}

/**
 * One thing to eat or do, in the content's own words. An item from an older page
 * (status B) carries the "Ask us" badge: it is something to ask about, not a promise.
 */
export function ExperienceEntry({
  item,
  children,
  as: Tag = 'li',
  className,
}: ExperienceEntryProps) {
  return (
    <Tag className={clsx('flex flex-col items-start gap-2.5 border-t border-line py-6', className)}>
      {item.status === 'B' ? <AskUsBadge label={askUsLabel} /> : null}
      <Heading level={3} size="xs">
        {item.title}
      </Heading>
      <p className="max-w-[54ch] text-ink-muted">{item.text}</p>
      {children}
    </Tag>
  );
}

export interface ExperienceListProps {
  items: readonly ExperienceItem[];
  /** How many columns the list spreads over on a wide screen. */
  columns?: 1 | 2 | 3;
  className?: string;
}

const COLUMN_CLASS = {
  1: '',
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-2 lg:grid-cols-3',
} as const;

export function ExperienceList({ items, columns = 1, className }: ExperienceListProps) {
  return (
    <ul className={clsx('grid gap-x-12', COLUMN_CLASS[columns], className)}>
      {items.map((item) => (
        <ExperienceEntry key={item.id} item={item} />
      ))}
    </ul>
  );
}
