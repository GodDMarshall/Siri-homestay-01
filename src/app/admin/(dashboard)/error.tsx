'use client';

import { TriangleAlert } from 'lucide-react';
import { Button, buttonClassName } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';

// A plain anchor on purpose: after a fault, a full page load is the most reliable way out.
const TODAY_HREF = '/admin';

function digestOf(error: unknown): string | null {
  if (error instanceof Error && 'digest' in error && typeof error.digest === 'string') {
    return error.digest;
  }
  return null;
}

// Shown inside the frame when a dashboard page fails while loading or saving.
// The menu stays, so the person is never stranded. Expected refusals ("those
// nights are taken") never come here: they are answered on the form itself.
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = digestOf(error);
  return (
    <div className="flex max-w-reading flex-col items-start gap-4 py-6 lg:py-12" role="alert">
      <TriangleAlert className="size-9 text-danger" aria-hidden="true" />
      <Heading level={1} size="md">
        This screen could not be shown
      </Heading>
      <p className="text-ink-muted">
        Something went wrong on the website&apos;s side, not yours. If you had just pressed a
        button, check whether the change was saved before pressing it again.
      </p>
      <div className="mt-2 flex flex-wrap gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <a href={TODAY_HREF} className={buttonClassName({ variant: 'secondary' })}>
          Go to Today
        </a>
      </div>
      {digest ? (
        <p className="text-xs text-ink-subtle">
          If it keeps happening, give this reference to whoever looks after the website: {digest}
        </p>
      ) : null}
    </div>
  );
}
