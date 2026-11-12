import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import manifest from '@/app/manifest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { roomSlugs } from '@/content/rooms';
import { site } from '@/content/site';
import { breadcrumbJsonLd, lodgingBusinessJsonLd, serialiseJsonLd } from '@/lib/seo/json-ld';
import { DEFAULT_TITLE, baseMetadata, pageMetadata } from '@/lib/seo/metadata';
import { disallowedPaths, publicRoutes } from '@/lib/seo/routes';
import { absoluteUrl, siteUrl } from '@/lib/seo/site-url';

const PUBLIC_DIR = path.join(process.cwd(), 'public');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('siteUrl', () => {
  it('falls back to the local address when nothing is configured', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(siteUrl()).toBe('http://localhost:3000');
  });

  it('drops trailing slashes from the configured address', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.example.in//');
    expect(siteUrl()).toBe('https://www.example.in');
    expect(absoluteUrl('/')).toBe('https://www.example.in');
    expect(absoluteUrl('/stay/timber-room')).toBe('https://www.example.in/stay/timber-room');
    expect(absoluteUrl('estate')).toBe('https://www.example.in/estate');
  });
});

describe('LodgingBusiness structured data', () => {
  // Only what docs/source/PROPERTY_FACTS.md marks as status A may appear.
  const ALLOWED_KEYS = [
    '@context',
    '@id',
    '@type',
    'address',
    'image',
    'name',
    'numberOfRooms',
    'telephone',
    'url',
  ];
  const ALLOWED_ADDRESS_KEYS = [
    '@type',
    'addressCountry',
    'addressLocality',
    'addressRegion',
    'postalCode',
    'streetAddress',
  ];
  // Unconfirmed, third-party or invented: none of these may ever be emitted.
  const FORBIDDEN_KEYS = [
    'aggregateRating',
    'amenityFeature',
    'checkinTime',
    'checkoutTime',
    'email',
    'geo',
    'hasMap',
    'latitude',
    'longitude',
    'makesOffer',
    'occupancy',
    'offers',
    'openingHours',
    'paymentAccepted',
    'petsAllowed',
    'priceRange',
    'review',
    'starRating',
  ];

  it('is a schema.org LodgingBusiness', () => {
    const data = lodgingBusinessJsonLd();
    expect(data['@context']).toBe('https://schema.org');
    expect(data['@type']).toBe('LodgingBusiness');
  });

  it('contains only the verified fields', () => {
    const data = lodgingBusinessJsonLd();
    expect(Object.keys(data).sort()).toEqual(ALLOWED_KEYS);
    expect(Object.keys(data.address).sort()).toEqual(ALLOWED_ADDRESS_KEYS);
  });

  it('contains no unverified field at any depth', () => {
    const json = JSON.stringify(lodgingBusinessJsonLd());
    for (const key of FORBIDDEN_KEYS) {
      expect(json, key).not.toContain(`"${key}"`);
    }
    // No tariff of any kind.
    expect(json).not.toMatch(/Rs|INR|₹|price/i);
  });

  it('states the name, the address parts, the phone number and the five villas', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.example.in');
    const data = lodgingBusinessJsonLd();
    expect(data.name).toBe('Siri Homestay');
    expect(data.url).toBe('https://www.example.in');
    expect(data['@id']).toBe('https://www.example.in/#lodging');
    expect(data.numberOfRooms).toBe(5);
    expect(data.telephone).toBe('+919845451273');
    expect(data.telephone).toBe(site.contact.phones[0]?.tel);
    expect(data.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'Joladal',
      addressLocality: 'Chikkamagaluru',
      addressRegion: 'Karnataka',
      postalCode: '577101',
      addressCountry: 'IN',
    });
  });

  it('points at photographs that exist, by absolute address', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.example.in');
    const { image } = lodgingBusinessJsonLd();
    expect(image.length).toBeGreaterThan(0);
    for (const url of image) {
      expect(url.startsWith('https://www.example.in/media/')).toBe(true);
      const file = path.join(PUBLIC_DIR, new URL(url).pathname);
      expect(existsSync(file), url).toBe(true);
    }
  });
});

describe('BreadcrumbList structured data', () => {
  it('numbers the trail from 1 and uses absolute addresses', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.example.in');
    const data = breadcrumbJsonLd([
      { name: 'Home', path: '/' },
      { name: 'Stay', path: '/stay' },
      { name: 'The Timber Room', path: '/stay/timber-room' },
    ]);
    expect(data['@context']).toBe('https://schema.org');
    expect(data['@type']).toBe('BreadcrumbList');
    expect(data.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.example.in' },
      { '@type': 'ListItem', position: 2, name: 'Stay', item: 'https://www.example.in/stay' },
      {
        '@type': 'ListItem',
        position: 3,
        name: 'The Timber Room',
        item: 'https://www.example.in/stay/timber-room',
      },
    ]);
  });

  it('gives an empty list for an empty trail', () => {
    expect(breadcrumbJsonLd([]).itemListElement).toEqual([]);
  });
});

describe('serialiseJsonLd', () => {
  it('produces JSON that reads back unchanged', () => {
    const data = lodgingBusinessJsonLd();
    expect(JSON.parse(serialiseJsonLd(data))).toEqual(data);
  });

  it('never lets the data close the script element', () => {
    const hostile = { name: '</script><script>alert(1)</script>', note: 'a < b' };
    const json = serialiseJsonLd(hostile);
    expect(json).not.toContain('<');
    expect(json).toContain('\\u003c/script>');
    expect(JSON.parse(json)).toEqual(hostile);
  });
});

describe('page metadata', () => {
  it('sets the title template and the default description', () => {
    expect(baseMetadata.title).toEqual({ default: DEFAULT_TITLE, template: '%s | Siri Homestay' });
    expect(baseMetadata.description).toBe(site.description);
    expect(DEFAULT_TITLE).toContain('Chikkamagaluru');
    // The spelling most guests search for appears once.
    expect(DEFAULT_TITLE.match(/Chikmagalur/g)).toHaveLength(1);
  });

  it('builds the canonical address and both social cards for a page', () => {
    const metadata = pageMetadata({
      title: 'The estate',
      description: 'The land and what stands on it.',
      path: '/estate',
    });
    expect(metadata.title).toBe('The estate');
    expect(metadata.alternates).toEqual({ canonical: '/estate' });
    expect(metadata.openGraph).toMatchObject({
      title: 'The estate | Siri Homestay',
      description: 'The land and what stands on it.',
      url: '/estate',
      siteName: 'Siri Homestay',
      locale: 'en_IN',
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'The estate | Siri Homestay',
    });
    expect(metadata.robots).toBeUndefined();
  });

  it('uses a social image from the manifest that exists on disk', () => {
    for (const imageId of [undefined, 'timber-bed', 'not-a-photograph']) {
      const metadata = pageMetadata({ title: 'Page', path: '/page', imageId });
      const images = metadata.openGraph?.images;
      const first = Array.isArray(images) ? images[0] : images;
      expect(first).toMatchObject({ width: 1200, height: 630 });
      const url = first && typeof first === 'object' && 'url' in first ? String(first.url) : '';
      expect(url).toMatch(/^\/media\/og\/.+\.jpg$/);
      expect(existsSync(path.join(PUBLIC_DIR, url)), url).toBe(true);
    }
  });

  it('keeps the home title and can ask search engines to stay away', () => {
    const home = pageMetadata({ path: '/' });
    expect(home.title).toBeUndefined();
    expect(home.openGraph).toMatchObject({ title: DEFAULT_TITLE });
    const hidden = pageMetadata({ title: 'Sent', path: '/enquire/sent', noIndex: true });
    expect(hidden.robots).toEqual({ index: false, follow: false });
  });
});

describe('robots, sitemap and manifest', () => {
  it('keeps crawlers out of the dashboard, the API and the lab', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.example.in');
    const result = robots();
    const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
    expect(rules).toHaveLength(1);
    expect(rules[0]?.userAgent).toBe('*');
    expect(rules[0]?.disallow).toEqual(['/admin', '/api', '/lab']);
    expect(disallowedPaths).toEqual(['/admin', '/api', '/lab']);
    expect(result.sitemap).toBe('https://www.example.in/sitemap.xml');
  });

  it('lists every public page once, with the three room journeys', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.example.in');
    const urls = sitemap().map((entry) => entry.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain('https://www.example.in');
    for (const slug of roomSlugs) {
      expect(urls).toContain(`https://www.example.in/stay/${slug}`);
    }
    expect(roomSlugs).toEqual(['timber-room', 'garden-room', 'white-room']);
    for (const item of [...site.nav, site.enquire]) {
      expect(urls, item.href).toContain(`https://www.example.in${item.href}`);
    }
    expect(urls).toContain('https://www.example.in/privacy');
  });

  it('leaves private and transient pages out of the sitemap', () => {
    const paths = publicRoutes.map((route) => route.path);
    for (const path of paths) {
      expect(path).not.toMatch(/^\/(admin|api|lab)(\/|$)/);
    }
    expect(paths).not.toContain('/enquire/sent');
    for (const route of publicRoutes) {
      expect(route.priority).toBeGreaterThan(0);
      expect(route.priority).toBeLessThanOrEqual(1);
    }
  });

  it('describes the site in the web manifest with the forest ground', () => {
    const result = manifest();
    expect(result.name).toBe('Siri Homestay');
    expect(result.start_url).toBe('/');
    expect(result.theme_color).toBe('#0d1712');
    expect(result.background_color).toBe('#0d1712');
    expect(result.icons?.map((icon) => icon.src)).toEqual(['/icon.svg', '/apple-icon']);
  });
});
