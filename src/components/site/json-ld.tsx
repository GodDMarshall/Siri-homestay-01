import { headers } from 'next/headers';
import { serialiseJsonLd } from '@/lib/seo/json-ld';

export interface JsonLdProps {
  /** A schema.org object from src/lib/seo/json-ld.ts. */
  data: object;
}

/**
 * Structured data for search engines. This is the project's one reviewed use of
 * dangerouslySetInnerHTML: the content is JSON built by our own code, serialised
 * with `<` escaped. The script carries the request's CSP nonce.
 */
export async function JsonLd({ data }: JsonLdProps) {
  // Prefetch requests skip the proxy and so carry no nonce.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <script
      type="application/ld+json"
      nonce={nonce}
      // eslint-disable-next-line no-restricted-syntax -- the reviewed exception: JSON-LD is data serialised by serialiseJsonLd, never markup
      dangerouslySetInnerHTML={{ __html: serialiseJsonLd(data) }}
    />
  );
}
