'use client';

import { Button, buttonClassName } from '@/components/ui/button';
import { Heading, Lead } from '@/components/ui/heading';
import { Logo } from '@/components/site/logo';

// A plain anchor on purpose: after a fault, a full page load is the most reliable way out.
const SIGN_IN_HREF = '/admin/login';

function digestOf(error: unknown): string | null {
  if (error instanceof Error && 'digest' in error && typeof error.digest === 'string') {
    return error.digest;
  }
  return null;
}

// Shown when the sign-in page or the dashboard's frame itself fails (most often
// because the database cannot be reached). Faults inside a signed-in screen are
// caught one level down, by (dashboard)/error.tsx, and keep the menu.
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = digestOf(error);
  return (
    <div className="surface-night flex min-h-dvh flex-col">
      <div className="shell flex h-header items-center">
        <Logo className="h-10" />
      </div>
      <main id="main" tabIndex={-1} className="shell flex flex-1 items-center py-section-sm">
        <div className="flex max-w-reading flex-col items-start gap-5" role="alert">
          <Heading level={1} size="lg">
            The dashboard could not be opened
          </Heading>
          <Lead>
            The fault is on the website&apos;s side, not yours. Wait a moment and try again. Nothing
            you have entered before is lost.
          </Lead>
          <div className="mt-2 flex flex-wrap gap-3">
            <Button onClick={() => retry()}>Try again</Button>
            <a href={SIGN_IN_HREF} className={buttonClassName({ variant: 'secondary' })}>
              Go to the sign-in page
            </a>
          </div>
          {digest ? (
            <p className="text-xs text-ink-subtle">
              If it keeps happening, give this reference to whoever looks after the website:{' '}
              {digest}
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
