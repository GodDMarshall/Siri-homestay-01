'use client';

// Shown when the root layout itself fails. It replaces the whole document, so it
// brings its own <html>, <body>, fonts and stylesheet.
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/manrope';
import './globals.css';
import { ErrorScreen } from '@/components/site/error-screen';
import { site } from '@/content/site';

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-IN">
      <body>
        <title>{`Something went wrong | ${site.name}`}</title>
        <ErrorScreen error={error} onRetry={retry} />
      </body>
    </html>
  );
}
