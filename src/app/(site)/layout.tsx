import type { ReactNode } from 'react';
import { JsonLd } from '@/components/site/json-ld';
import { SiteFooter } from '@/components/site/site-footer';
import { SiteHeader } from '@/components/site/site-header';
import { lodgingBusinessJsonLd } from '@/lib/seo/json-ld';

// Chrome of every public page. Pages render inside <main id="main">, the target
// of the skip link. The homestay's structured data is emitted here once, so pages
// add only what is their own (a breadcrumb trail).
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="site-frame">
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter />
      <JsonLd data={lodgingBusinessJsonLd()} />
    </div>
  );
}
