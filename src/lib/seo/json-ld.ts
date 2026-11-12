import { getMedia, ogImage } from '@/content/media';
import { site } from '@/content/site';
import { absoluteUrl, siteUrl } from './site-url';

/** The number of villas (client, November 2026; status A in the facts file). */
const NUMBER_OF_VILLAS = 5;

export interface PostalAddressJsonLd {
  '@type': 'PostalAddress';
  streetAddress: string;
  addressLocality: string;
  addressRegion: string;
  postalCode: string;
  addressCountry: string;
}

export interface LodgingBusinessJsonLd {
  '@context': 'https://schema.org';
  '@type': 'LodgingBusiness';
  '@id': string;
  name: string;
  url: string;
  image: string[];
  telephone?: string;
  address: PostalAddressJsonLd;
  numberOfRooms: number;
}

/**
 * The homestay as schema.org structured data. It states only what the facts file
 * marks as status A: the name, the address, the first phone number, the address
 * of the site, two photographs and the five villas. No prices, ratings, check-in
 * times, amenities or map coordinates: none of those is confirmed.
 */
export function lodgingBusinessJsonLd(): LodgingBusinessJsonLd {
  const phone = site.contact.phones[0];
  return {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    '@id': `${siteUrl()}/#lodging`,
    name: site.name,
    url: siteUrl(),
    image: [absoluteUrl(ogImage().src), absoluteUrl(getMedia('ext-villas-day').jpeg.src)],
    ...(phone ? { telephone: phone.tel } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.address.locality,
      addressLocality: site.address.district,
      addressRegion: site.address.region,
      postalCode: site.address.postalCode,
      addressCountry: site.address.countryCode,
    },
    numberOfRooms: NUMBER_OF_VILLAS,
  };
}

/**
 * JSON for an inline script element. `<` is written as \u003c, so nothing in the
 * data can close the element or open another one.
 */
export function serialiseJsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export interface BreadcrumbInput {
  name: string;
  /** Path on this site, e.g. "/stay". */
  path: string;
}

export interface BreadcrumbListJsonLd {
  '@context': 'https://schema.org';
  '@type': 'BreadcrumbList';
  itemListElement: Array<{
    '@type': 'ListItem';
    position: number;
    name: string;
    item: string;
  }>;
}

/** A page's trail from the home page, for search results. Pass the items in order, home first. */
export function breadcrumbJsonLd(items: readonly BreadcrumbInput[]): BreadcrumbListJsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}
