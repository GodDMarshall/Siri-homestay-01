import clsx from 'clsx';

export interface SkeletonProps {
  /** block: a box sized by className. text: one line of text. circle: an avatar or icon. */
  shape?: 'block' | 'text' | 'circle';
  /** Size it with utilities, e.g. "h-40 w-full" or "w-2/3". */
  className?: string;
}

/**
 * A placeholder shape for content that is on its way. Hidden from screen readers:
 * put aria-busy on the region that is loading instead.
 */
export function Skeleton({ shape = 'block', className }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={clsx('ui-skeleton', shape !== 'block' && `ui-skeleton--${shape}`, className)}
    />
  );
}
