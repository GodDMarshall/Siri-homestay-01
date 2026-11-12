import clsx from 'clsx';
import { Search, X } from 'lucide-react';
import Form from 'next/form';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { hrefWithQuery } from '@/lib/admin/list-params';

export interface FilterBarProps {
  /** The list's own path: the form sends its fields there as a query string. */
  action: string;
  /** Names the form for screen readers: "Filter enquiries". */
  label: string;
  /** How many of this form's filters are on. Above zero, a "Clear" link appears; it keeps `keep`. */
  activeCount?: number;
  /**
   * Query parameters to keep when the filters change, as hidden fields: a page
   * size, a tab. Never `page`: a new filter starts at the first page.
   */
  keep?: Readonly<Record<string, string | undefined>>;
  /** Label of the submit button. */
  submitLabel?: string;
  className?: string;
  /** The filter fields: design-system `Field`s with a `name` and a `defaultValue` from the URL. */
  children: ReactNode;
}

/**
 * The filters of a list. It is a GET form, so the chosen filters become the
 * page's address: a filtered view can be bookmarked, and Back returns to the
 * previous one. With JavaScript the list updates without a full reload; without
 * it the same form simply loads the address.
 */
export function FilterBar({
  action,
  label,
  activeCount = 0,
  keep,
  submitLabel = 'Show results',
  className,
  children,
}: FilterBarProps) {
  return (
    <Form
      action={action}
      role="search"
      aria-label={label}
      className={clsx(
        'flex flex-col gap-4 rounded-lg border border-line bg-raised p-4 sm:p-5',
        className,
      )}
    >
      {keep
        ? Object.entries(keep).map(([name, value]) =>
            value ? <input key={name} type="hidden" name={name} value={value} /> : null,
          )
        : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" variant="secondary" size="sm">
          <Search className="size-4" aria-hidden="true" />
          {submitLabel}
        </Button>
        {activeCount > 0 ? (
          <Link
            href={hrefWithQuery(action, keep ?? {})}
            className="link inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold"
          >
            <X className="size-4" aria-hidden="true" />
            Clear {activeCount === 1 ? 'the filter' : `all ${activeCount} filters`}
          </Link>
        ) : null}
      </div>
    </Form>
  );
}

export interface FilterTab {
  /** Unique within the row. */
  key: string;
  label: string;
  /** The address of the list with this choice (build it with `hrefWithQuery`). */
  href: string;
  /** How many records the choice holds, when that is known. */
  count?: number;
  current: boolean;
}

export interface FilterTabsProps {
  /** Names the row for screen readers: "Enquiries by status". */
  label: string;
  tabs: readonly FilterTab[];
  className?: string;
}

/**
 * A row of links that switch one filter (usually the status) with a single tap,
 * each with its count. Plain links: the choice is in the address, and the one
 * that is on is marked for screen readers as well as for the eye.
 */
export function FilterTabs({ label, tabs, className }: FilterTabsProps) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link
              href={tab.href}
              aria-current={tab.current ? 'true' : undefined}
              className={clsx(
                'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors duration-quick',
                tab.current
                  ? 'border-action bg-action text-on-action'
                  : 'border-line-strong bg-raised text-ink hover:bg-sunken',
              )}
            >
              {tab.label}
              {tab.count !== undefined ? (
                <span
                  className={clsx(
                    'rounded-full px-2 text-xs leading-5 font-bold tabular-nums',
                    tab.current ? 'bg-on-action text-action' : 'bg-sunken text-ink-muted',
                  )}
                >
                  {tab.count}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
