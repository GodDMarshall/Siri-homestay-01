import { Compass } from 'lucide-react';
import type { Metadata } from 'next';
import { ButtonLink } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';

export const metadata: Metadata = { title: 'Page not found' };

// Shown inside the frame when a dashboard address leads nowhere: a mistyped
// address, or a record that no longer exists (a page calls notFound()).
export default function DashboardNotFound() {
  return (
    <div className="flex max-w-reading flex-col items-start gap-4 py-6 lg:py-12">
      <Compass className="size-9 text-tile" aria-hidden="true" />
      <Heading level={1} size="md">
        This page is not in the dashboard
      </Heading>
      <p className="text-ink-muted">
        The address may have a small mistake in it, or the booking, enquiry or guest it pointed to
        is no longer there. Use the menu to find what you were looking for.
      </p>
      <ButtonLink href="/admin" className="mt-2">
        Go to Today
      </ButtonLink>
    </div>
  );
}
