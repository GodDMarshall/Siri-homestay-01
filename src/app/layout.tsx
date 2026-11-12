import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
// Fonts first, then the tokens and styles that name them. `full` carries the
// weight, optical-size and softness axes of Fraunces; the italic file is only
// downloaded by a page that sets text in italics.
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/manrope';
import './globals.css';
import { CinemaRoot } from '@/components/cinema/cinema-root';
import { SkipLink } from '@/components/site/skip-link';
import { MOTION_COOKIE, htmlMotionAttribute, isReduceCookieValue } from '@/lib/cinema/preference';
import { baseMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = baseMetadata;

// forest-950: the browser's own chrome matches the header.
export const viewport: Viewport = { themeColor: '#0d1712' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading a cookie makes every route render per request. The nonce-based
  // Content-Security-Policy depends on that: a page built ahead of time would
  // ship its scripts without the nonce and never become interactive.
  const cookieStore = await cookies();
  // A returning visitor who switched "Reduce motion" on gets still pages from the first byte.
  const savedMotion = cookieStore.get(MOTION_COOKIE)?.value;

  return (
    <html lang="en-IN" data-motion={htmlMotionAttribute(savedMotion)}>
      <body>
        <SkipLink />
        <CinemaRoot initialReduced={isReduceCookieValue(savedMotion)}>{children}</CinemaRoot>
      </body>
    </html>
  );
}
