import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Everything under /admin: the sign-in page and, inside the (dashboard) group,
// every signed-in screen. This layout only sets what they share: the title
// pattern, and that none of it is for search engines. It draws nothing, so the
// sign-in page is not wrapped by the dashboard's frame.
export const metadata: Metadata = {
  title: { default: 'Dashboard', template: '%s | Siri Homestay dashboard' },
  description: 'The private dashboard of Siri Homestay.',
  robots: { index: false, follow: false },
  // The public site's sharing cards do not belong on private pages.
  openGraph: null,
  twitter: null,
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
