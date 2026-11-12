import clsx from 'clsx';
import Link from 'next/link';
import type { ReactNode } from 'react';

export interface RowLinkProps {
  /** The record's own page. */
  href: string;
  /** What names the row: the guest, the reference, the villa. */
  children: ReactNode;
  className?: string;
}

/**
 * The link that opens a record from a list: in the naming cell of a table row,
 * or at the head of a list item. It looks like a link and is 44 px tall, so it
 * can be hit with a thumb when the table is stacked into cards on a phone.
 */
export function RowLink({ href, children, className }: RowLinkProps) {
  return (
    <Link
      href={href}
      className={clsx(
        'link inline-flex min-h-11 items-center font-semibold [overflow-wrap:anywhere] text-ink',
        className,
      )}
    >
      {children}
    </Link>
  );
}
