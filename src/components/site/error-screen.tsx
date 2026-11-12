import { Button, buttonClassName } from '@/components/ui/button';
import { Eyebrow, Heading, Lead } from '@/components/ui/heading';
import { site } from '@/content/site';
import { Logo } from './logo';

// A plain anchor on purpose: after an error a full page load is the most reliable way back.
const HOME_HREF = '/';

function digestOf(error: unknown): string | null {
  if (error instanceof Error && 'digest' in error && typeof error.digest === 'string') {
    return error.digest;
  }
  return null;
}

export interface ErrorScreenProps {
  /** The value the error boundary caught. Only its reference code is shown. */
  error: unknown;
  /** Re-fetches and re-renders the part of the page that failed. */
  onRetry: () => void;
}

/**
 * What a visitor sees when a page fails: what happened, what to do next, and how
 * to reach a person. Shared by error.tsx and global-error.tsx, so it depends on
 * nothing that could itself be the cause of the failure.
 */
export function ErrorScreen({ error, onRetry }: ErrorScreenProps) {
  const digest = digestOf(error);
  const phone = site.contact.phones[0];

  return (
    <div className="surface-night flex min-h-dvh flex-col">
      <div className="shell-wide flex h-header items-center">
        <a href={HOME_HREF} className="inline-flex min-h-11 items-center rounded-sm">
          <Logo label={`${site.name}, home`} className="site-header__logo" />
        </a>
      </div>
      <main id="main" tabIndex={-1} className="shell flex flex-1 items-center py-section-sm">
        <div className="flex max-w-reading flex-col items-start gap-5">
          <Eyebrow>Something went wrong</Eyebrow>
          <Heading level={1} size="lg">
            This page could not be shown
          </Heading>
          <Lead>
            The fault is on our side, not yours. Please try again.
            {phone ? (
              <>
                {' '}
                If it keeps happening, call us on{' '}
                <a className="link whitespace-nowrap" href={`tel:${phone.tel}`}>
                  {phone.display}
                </a>{' '}
                and we will help you directly.
              </>
            ) : null}
          </Lead>
          <div className="mt-2 flex flex-wrap gap-3">
            <Button onClick={() => onRetry()}>Try again</Button>
            <a href={HOME_HREF} className={buttonClassName({ variant: 'secondary' })}>
              Back to the home page
            </a>
          </div>
          {digest ? (
            <p className="text-xs text-ink-subtle">
              If you call, this reference helps us find the fault: {digest}
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
