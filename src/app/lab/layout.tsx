import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

// No title here: a plain title in a layout would end the root layout's title template
// for every page below it.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// The lab holds working pages for the people building the site (the style guide,
// the motion test bench). It never ships: in a production build every address
// under /lab answers "not found".
export default function LabLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === 'production') {
    notFound();
  }
  return children;
}
