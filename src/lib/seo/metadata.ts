import type { Metadata } from 'next';
import { ogImage } from '@/content/media';
import { site } from '@/content/site';
import { siteUrl } from './site-url';

/** The home page's title: the name, the place, and once the spelling most guests search for. */
export const DEFAULT_TITLE = `${site.name}, ${site.address.locality}, ${site.address.district} (${site.address.districtCommonSpelling})`;

const OG_IMAGE_ALT = 'Villas at Siri Homestay, Joladal, Chikkamagaluru';

function socialImage(imageId?: string) {
  const image = ogImage(imageId);
  return { url: image.src, width: image.width, height: image.height, alt: OG_IMAGE_ALT };
}

function openGraph(title: string, description: string, path: string, imageId?: string) {
  return {
    type: 'website',
    siteName: site.name,
    locale: 'en_IN',
    title,
    description,
    url: path,
    images: [socialImage(imageId)],
  } satisfies Metadata['openGraph'];
}

function twitter(title: string, description: string, imageId?: string) {
  return {
    card: 'summary_large_image',
    title,
    description,
    images: [socialImage(imageId)],
  } satisfies Metadata['twitter'];
}

/** Defaults for every route, exported from the root layout. */
export const baseMetadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: DEFAULT_TITLE, template: `%s | ${site.name}` },
  description: site.description,
  applicationName: site.name,
  // Phone numbers are already tel: links; stop iOS from restyling other digits.
  formatDetection: { telephone: false, address: false, email: false },
  openGraph: openGraph(DEFAULT_TITLE, site.description, '/'),
  twitter: twitter(DEFAULT_TITLE, site.description),
};

export interface PageMetadataInput {
  /** The page's own title; the layout appends the site name. Omit on the home page. */
  title?: string;
  /** One or two sentences, true to the facts file. Defaults to the site description. */
  description?: string;
  /** The page's path, e.g. "/estate". Becomes the canonical address. */
  path: string;
  /** Catalogue id of a photograph that has a social-share image; others fall back to the default. */
  imageId?: string;
  /** Keep the page out of search results. */
  noIndex?: boolean;
}

/**
 * Metadata for one page: title, description, canonical address, and complete
 * Open Graph and Twitter cards. Metadata merges shallowly, so a page that set only
 * part of `openGraph` would lose the rest: always build it here.
 *
 *   export const metadata = pageMetadata({ title: 'The estate', path: '/estate' });
 */
export function pageMetadata({
  title,
  description = site.description,
  path,
  imageId,
  noIndex = false,
}: PageMetadataInput): Metadata {
  const socialTitle = title ? `${title} | ${site.name}` : DEFAULT_TITLE;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: path },
    openGraph: openGraph(socialTitle, description, path, imageId),
    twitter: twitter(socialTitle, description, imageId),
    ...(noIndex ? { robots: { index: false, follow: false } } : {}),
  };
}
