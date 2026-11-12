import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Logo } from '@/components/site/logo';
import { Heading } from '@/components/ui/heading';
import { Notice } from '@/components/ui/notice';
import { firstParam, type ListPageProps } from '@/lib/admin/list-params';
import { DASHBOARD_HOME, safeNextPath } from '@/lib/auth/access';
import { getAdmin } from '@/lib/auth/guards';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

/** What the page says after a sign-out. Fixed sentences chosen by a fixed code: never text from the address. */
const SIGNED_OUT_NOTES: Readonly<Record<string, string>> = {
  here: 'You are signed out on this device.',
  everywhere: 'You are signed out on every device.',
};

export default async function LoginPage({ searchParams }: ListPageProps) {
  const params = await searchParams;
  // `next` is written by the proxy, but anyone can write the address: only a
  // path inside the dashboard survives this.
  const next = safeNextPath(firstParam(params, 'next'));

  // Already signed in: straight to where they were going.
  if (await getAdmin()) redirect(next);

  const signedOut = SIGNED_OUT_NOTES[firstParam(params, 'signed-out') ?? ''];
  const returning = next !== DASHBOARD_HOME;

  return (
    <div className="surface-night flex min-h-dvh flex-col">
      <main
        id="main"
        tabIndex={-1}
        className="flex flex-1 flex-col items-center justify-center gap-8 px-gutter py-10"
      >
        <Logo className="h-14" />
        <div className="surface-day w-full max-w-md rounded-lg p-6 shadow-lg sm:p-8">
          <div className="mb-6 flex flex-col gap-2">
            <Heading level={1} size="sm">
              Sign in to the dashboard
            </Heading>
            <p className="text-sm text-ink-muted">
              {returning
                ? 'Sign in to carry on to the page you asked for.'
                : 'For the owner and staff of Siri Homestay.'}
            </p>
          </div>
          {signedOut ? (
            <Notice tone="success" className="mb-5">
              <p>{signedOut}</p>
            </Notice>
          ) : null}
          <LoginForm next={next} />
          <div className="mt-6 flex flex-col gap-2 border-t border-line pt-5 text-sm text-ink-muted">
            <p>
              <strong className="text-ink">Cannot get in?</strong> After five wrong attempts,
              signing in is paused for 15 minutes; then try again with care.
            </p>
            <p>
              If you have forgotten your password, ask the person who looks after the website to set
              a new one for you. It takes them a minute.
            </p>
          </div>
        </div>
        <p className="text-sm text-ink-muted">
          {/* No prefetch: the home page is the heaviest page of the site, and few people go there from here. */}
          <Link href="/" prefetch={false}>
            Back to the Siri Homestay website
          </Link>
        </p>
      </main>
    </div>
  );
}
