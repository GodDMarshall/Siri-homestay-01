import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  /** A lucide icon element, decorative. */
  icon?: ReactNode;
  title: ReactNode;
  /** One or two sentences: why it is empty and what to do next. */
  children?: ReactNode;
  /** A button or link that leads out of the empty state. */
  action?: ReactNode;
  /** Heading level of the title, to fit the page outline. */
  headingLevel?: 2 | 3 | 4;
  className?: string;
}

/** What a list shows when it has nothing in it yet. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  headingLevel = 3,
  className,
}: EmptyStateProps) {
  const Title = `h${headingLevel}` as const;
  return (
    <div className={clsx('ui-empty', className)}>
      {icon ? (
        <span className="ui-empty__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <Title className="ui-empty__title">{title}</Title>
      {children ? <p className="ui-empty__text">{children}</p> : null}
      {action ? <div className="ui-empty__action">{action}</div> : null}
    </div>
  );
}
