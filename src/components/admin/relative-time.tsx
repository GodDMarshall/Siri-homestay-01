import { formatExactTime, formatRelativeTime, formatWaiting } from '@/lib/admin/format';

export interface RelativeTimeProps {
  /** The moment something happened. */
  at: Date;
  /**
   * The moment to measure from. Pass one value for a whole page (for example
   * `view.readAt`) so every line agrees; the time of rendering is used otherwise.
   */
  now?: Date;
  /** `ago`: "3 hours ago", "yesterday, 21:40". `waiting`: "3 hours", for "has waited ...". */
  mode?: 'ago' | 'waiting';
  className?: string;
}

/**
 * When something happened, relative to now, as text rendered on the server.
 * "Today" and "yesterday" are days at the property, so the wording is right at
 * midnight in Asia/Kolkata wherever the server or the phone is. The exact
 * moment is in the tooltip and in the `datetime` attribute.
 */
export function RelativeTime({ at, now, mode = 'ago', className }: RelativeTimeProps) {
  const reference = now ?? new Date();
  const text =
    mode === 'waiting' ? formatWaiting(at, reference) : formatRelativeTime(at, reference);
  return (
    <time dateTime={at.toISOString()} title={formatExactTime(at)} className={className}>
      {text}
    </time>
  );
}
