import clsx from 'clsx';
import { useId, type ReactNode } from 'react';

export interface SectionCardProps {
  /** The section's heading (an h2 unless `headingLevel` says otherwise), in sentence case. */
  title: ReactNode;
  /** A line under the heading: what the section answers. */
  description?: ReactNode;
  /** A link or button for the section, at the heading's right: "All bookings". */
  action?: ReactNode;
  /** A count or a badge beside the heading. */
  aside?: ReactNode;
  headingLevel?: 2 | 3;
  /** `flush` removes the inner padding of the body, for a table or a list that reaches the edges. */
  padding?: 'normal' | 'flush';
  className?: string;
  children: ReactNode;
}

/**
 * One block of a dashboard page: a headed panel on the day surface. The panel
 * is a labelled region, so a screen-reader user can jump from block to block.
 */
export function SectionCard({
  title,
  description,
  action,
  aside,
  headingLevel = 2,
  padding = 'normal',
  className,
  children,
}: SectionCardProps) {
  const headingId = useId();
  const Title = `h${headingLevel}` as const;
  return (
    <section
      aria-labelledby={headingId}
      className={clsx('rounded-lg border border-line bg-raised shadow-sm', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 pb-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Title id={headingId} className="font-display text-xl text-ink">
              {title}
            </Title>
            {aside}
          </div>
          {description ? <p className="text-sm text-ink-muted">{description}</p> : null}
        </div>
        {action ? <div className="flex flex-none items-center">{action}</div> : null}
      </div>
      <div className={padding === 'flush' ? undefined : 'px-5 pb-5 sm:px-6 sm:pb-6'}>
        {children}
      </div>
    </section>
  );
}
