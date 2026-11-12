import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Heading } from '@/components/ui/heading';
import { FlashMessage } from './flash-message';

export interface PageHeaderProps {
  /** The page's h1, in sentence case: "Enquiries", "Booking SR-4M8T2X". */
  title: ReactNode;
  /** One or two plain sentences under the title: what this screen is for, or the record's key facts. */
  description?: ReactNode;
  /** A short line above the title: today's date, the kind of record. */
  eyebrow?: ReactNode;
  /** Where a detail page came from: `{ href: '/admin/enquiries', label: 'Enquiries' }`. */
  back?: { href: string; label: string };
  /** Shown beside the title: a status badge on a record's page. */
  status?: ReactNode;
  /** The page's main action (one primary button) and any secondary ones, right-aligned on wide screens. */
  actions?: ReactNode;
  /** Set false on a page that renders `<FlashMessage />` itself somewhere else. */
  flash?: boolean;
}

/**
 * The top of every dashboard page: where you came from, the title, what the
 * page is for, and its main action. It also shows, once, the confirmation left
 * by an action that redirected here.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  back,
  status,
  actions,
  flash = true,
}: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-col gap-4 lg:mb-8">
      {back ? (
        <Link
          href={back.href}
          className="-ml-1 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-sm font-semibold text-ink-muted transition-colors duration-quick hover:text-ink"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          <span>
            <span className="sr-only">Back to </span>
            {back.label}
          </span>
        </Link>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          {eyebrow ? (
            <p className="text-2xs font-bold tracking-caps text-ink-muted uppercase">{eyebrow}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Heading level={1} size="md">
              {title}
            </Heading>
            {status}
          </div>
          {description ? (
            <p className="max-w-reading text-base text-pretty text-ink-muted">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-none flex-wrap items-center gap-3">{actions}</div>
        ) : null}
      </div>
      {flash ? <FlashMessage /> : null}
    </header>
  );
}
