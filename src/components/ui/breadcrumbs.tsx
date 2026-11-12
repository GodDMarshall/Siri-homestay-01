import clsx from 'clsx';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

export interface Crumb {
  label: string;
  /** Omit on the last item: the current page is not a link. */
  href?: string;
}

export interface BreadcrumbsProps {
  /** From the home page down to the current page. */
  items: readonly Crumb[];
  className?: string;
}

/** The trail from the home page to this one. */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  const lastIndex = items.length - 1;
  return (
    <nav aria-label="Breadcrumb" className={clsx('ui-breadcrumbs', className)}>
      <ol>
        {items.map((item, index) => (
          <li key={`${item.href ?? 'current'}-${item.label}`}>
            {index > 0 ? <ChevronRight aria-hidden="true" /> : null}
            {item.href && index !== lastIndex ? (
              <Link href={item.href}>{item.label}</Link>
            ) : (
              <span aria-current={index === lastIndex ? 'page' : undefined}>{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
