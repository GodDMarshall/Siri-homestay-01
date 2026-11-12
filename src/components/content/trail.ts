import type { Crumb } from '@/components/ui/breadcrumbs';
import { site } from '@/content/site';
import type { BreadcrumbInput } from '@/lib/seo/json-ld';

const HOME: BreadcrumbInput = { name: 'Home', path: '/' };

/**
 * The trail from the home page to a top-level page, named as the navigation names
 * it. Pass `label` for a page the navigation does not list.
 */
export function trailTo(path: string, label?: string): BreadcrumbInput[] {
  const name = label ?? site.nav.find((item) => item.href === path)?.label ?? path;
  return [HOME, { name, path }];
}

/** The same trail for the visible breadcrumbs: the last item is the page itself, not a link. */
export function toCrumbs(trail: readonly BreadcrumbInput[]): Crumb[] {
  return trail.map((item, index) =>
    index === trail.length - 1 ? { label: item.name } : { label: item.name, href: item.path },
  );
}
