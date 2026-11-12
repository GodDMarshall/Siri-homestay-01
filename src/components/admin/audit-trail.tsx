import clsx from 'clsx';
import { actionLabel } from '@/lib/admin/labels';
import type { AuditTrailEntry } from '@/lib/booking/types';
import { RelativeTime } from './relative-time';

export interface AuditTrailProps {
  /** Newest first: `auditTrail` of a booking or an enquiry, or `listRecordHistory(...)`. */
  entries: readonly AuditTrailEntry[];
  /** How many entries to show before the rest is folded away. */
  initial?: number;
  /** One moment for every "3 hours ago" in the list. */
  now?: Date;
  /** What to say when nothing has been recorded. */
  emptyText?: string;
  className?: string;
}

function Entry({ entry, now }: { entry: AuditTrailEntry; now: Date }) {
  return (
    <li className="group relative pb-5 pl-6 last:pb-0">
      {/* The line of the trail and the mark of this entry: decoration only. */}
      <span
        className="absolute top-2 bottom-0 left-[0.3125rem] w-px bg-line group-last:hidden"
        aria-hidden="true"
      />
      <span
        className="absolute top-[0.4375rem] left-0 size-[0.6875rem] rounded-full border-2 border-tile bg-raised"
        aria-hidden="true"
      />
      <p className="text-sm font-semibold text-ink">{actionLabel(entry.action)}</p>
      <p className="mt-0.5 text-sm text-pretty text-ink-muted">{entry.summary}</p>
      <p className="mt-1 text-xs text-ink-subtle">
        {entry.actorLabel}, <RelativeTime at={entry.at} now={now} />
      </p>
    </li>
  );
}

/**
 * What happened to one record and who did it, newest first. Older entries are
 * folded under "Show earlier history", which opens without JavaScript.
 */
export function AuditTrail({
  entries,
  initial = 6,
  now,
  emptyText = 'Nothing has been recorded for this yet.',
  className,
}: AuditTrailProps) {
  const reference = now ?? new Date();
  if (entries.length === 0) {
    return <p className={clsx('text-sm text-ink-muted', className)}>{emptyText}</p>;
  }
  const first = entries.slice(0, initial);
  const rest = entries.slice(initial);

  return (
    <div className={className}>
      <ol>
        {first.map((entry) => (
          <Entry key={entry.id} entry={entry} now={reference} />
        ))}
      </ol>
      {rest.length > 0 ? (
        <details className="mt-4">
          <summary className="link inline-flex min-h-11 items-center text-sm font-semibold">
            Show earlier history ({rest.length} more)
          </summary>
          <ol className="mt-3">
            {rest.map((entry) => (
              <Entry key={entry.id} entry={entry} now={reference} />
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
