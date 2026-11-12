import { roomSlugs } from '@/content/rooms';

export interface PublicRoute {
  path: string;
  /** How much the page matters relative to the others, for the sitemap (0 to 1). */
  priority: number;
}

/**
 * Every public page a search engine should know about, in the order of the site's
 * navigation. `/enquire/sent`, the dashboard, the API and the style guide are left out.
 */
export const publicRoutes: readonly PublicRoute[] = [
  { path: '/', priority: 1 },
  { path: '/explore', priority: 0.8 },
  { path: '/stay', priority: 0.9 },
  ...roomSlugs.map((slug) => ({ path: `/stay/${slug}`, priority: 0.8 })),
  { path: '/estate', priority: 0.7 },
  { path: '/experiences', priority: 0.7 },
  { path: '/gallery', priority: 0.6 },
  { path: '/location', priority: 0.7 },
  { path: '/contact', priority: 0.7 },
  { path: '/enquire', priority: 0.9 },
  { path: '/privacy', priority: 0.2 },
];

/** Paths that crawlers are asked to stay out of. */
export const disallowedPaths: readonly string[] = ['/admin', '/api', '/lab'];
