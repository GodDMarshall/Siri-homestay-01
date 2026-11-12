// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExperienceEntry } from '@/components/content/experience-list';
import { galleryGroups, gallerySummary, tagFilters } from '@/components/content/gallery';
import { GalleryFilter } from '@/components/content/gallery-filter';
import { GalleryGrid } from '@/components/content/gallery-grid';
import { SLIDE_ATTRIBUTE } from '@/components/content/lightbox-model';
import { ONWARD_TARGETS, OnwardLinks } from '@/components/content/onward-links';
import { PhotoBand } from '@/components/content/photo-band';
import { RoadSketch, SKETCH_NOTE } from '@/components/content/road-sketch';
import { toCrumbs, trailTo } from '@/components/content/trail';
import { askUsLabel, thingsToDo } from '@/content/experiences';
import { roadSketch } from '@/content/location';
import { allMedia, getMedia } from '@/content/media';
import { site } from '@/content/site';
import { publicRoutes } from '@/lib/seo/routes';

afterEach(cleanup);

describe('RoadSketch', () => {
  it('draws the sketch twice, each an image named as a sketch that is not to scale', () => {
    render(<RoadSketch />);
    const drawings = screen.getAllByRole('img');
    expect(drawings).toHaveLength(2);
    for (const drawing of drawings) {
      expect(drawing.tagName.toLowerCase()).toBe('svg');
      const title = drawing.querySelector('title');
      const summary = drawing.querySelector('desc');
      expect(title?.textContent).toBe(`${roadSketch.title}. ${SKETCH_NOTE}.`);
      expect(summary?.textContent).toBe(roadSketch.summary);
      expect(drawing.getAttribute('aria-labelledby')).toBe(title?.id);
      expect(drawing.getAttribute('aria-describedby')).toBe(summary?.id);
      expect(drawing.getAttribute('viewBox')).toMatch(/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/);
    }
    // The two drawings never share an id.
    const ids = drawings.flatMap((drawing) =>
      [...drawing.querySelectorAll('[id]')].map((element) => element.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('says in plain sight that it is a sketch, and carries the caption of the content', () => {
    render(<RoadSketch />);
    expect(screen.getByText(SKETCH_NOTE)).toBeTruthy();
    expect(SKETCH_NOTE).toBe('Sketch, not to scale');
    expect(screen.getByText(roadSketch.caption)).toBeTruthy();
  });

  it('gives the roads in words as well, one sentence for each', () => {
    const { container } = render(<RoadSketch />);
    const details = container.querySelector('details');
    expect(details).not.toBeNull();
    if (!details) return;
    expect(details.querySelector('summary')?.textContent).toContain('sketch in words');
    const items = within(details).getAllByRole('listitem', { hidden: true });
    expect(items.map((item) => item.textContent)).toEqual(
      roadSketch.roads.map((road) => road.description),
    );
  });

  it('shows no distance, scale or compass point', () => {
    const { container } = render(<RoadSketch />);
    const text = [...container.querySelectorAll('svg text')]
      .map((node) => node.textContent)
      .join(' ');
    expect(text).not.toMatch(/\bkm\b|\bmetres?\b|\bminutes?\b|\bnorth\b|\bsouth\b/i);
    expect(text).not.toMatch(/\d/);
  });
});

describe('GalleryGrid', () => {
  it('links every photograph to its largest JPEG and names the slide it opens', () => {
    const { container } = render(<GalleryGrid groups={galleryGroups(null)} />);
    const links = [...container.querySelectorAll<HTMLAnchorElement>(`a[${SLIDE_ATTRIBUTE}]`)];
    expect(links).toHaveLength(30);
    for (const link of links) {
      const item = allMedia.find(
        (candidate) => candidate.id === link.getAttribute(SLIDE_ATTRIBUTE),
      );
      expect(item).toBeDefined();
      expect(link.getAttribute('href')).toBe(item?.jpeg.src);
      // The picture reserves its space, so nothing moves while it loads.
      const img = link.querySelector('img');
      expect(img?.getAttribute('width')).toBe(String(item?.jpeg.width));
      expect(img?.getAttribute('height')).toBe(String(item?.jpeg.height));
      expect(img?.getAttribute('alt')).toBe(item?.alt);
      expect(link.closest('figure')?.querySelector('figcaption')?.textContent).toBe(item?.caption);
    }
  });

  it('groups them under headings with a count', () => {
    render(<GalleryGrid groups={galleryGroups(null)} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent)).toEqual([
      'Outside',
      'Inside',
    ]);
    expect(screen.getByText('17 photographs')).toBeTruthy();
    expect(screen.getByText('13 photographs')).toBeTruthy();
  });
});

describe('GalleryFilter', () => {
  it('is a set of plain links with a ?tag= query, the active one marked', () => {
    render(<GalleryFilter filters={tagFilters('night')} summary={gallerySummary('night')} />);
    const nav = screen.getByRole('navigation', { name: 'Filter photographs' });
    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(16);
    expect(links[0]?.getAttribute('href')).toBe('/gallery');
    expect(within(nav).getByRole('link', { name: /^Lawn/ }).getAttribute('href')).toBe(
      '/gallery?tag=lawn',
    );
    const current = links.filter((link) => link.getAttribute('aria-current') === 'true');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute('href')).toBe('/gallery?tag=night');
    expect(within(nav).getByRole('status').textContent).toBe('Showing 4 of 30 photographs: Night.');
  });
});

describe('PhotoBand', () => {
  it('caps a photograph at one and a half times its pixel width', () => {
    const { container } = render(<PhotoBand id="ext-villa-dusk" />);
    const item = getMedia('ext-villa-dusk');
    const figure = container.querySelector('figure');
    expect(figure?.style.maxWidth).toBe(`${Math.floor(item.width * 1.5)}px`);
    expect(figure?.querySelector('figcaption')?.textContent).toBe(item.caption);
  });

  it('refuses a phone photograph: those are never shown full width', () => {
    expect(() => render(<PhotoBand id="lawn-day" />)).toThrow(/phone photograph/);
  });
});

describe('ExperienceEntry', () => {
  it('badges an item from an older page with "Ask us" and leaves a confirmed one plain', () => {
    const asked = thingsToDo.items.find((item) => item.status === 'B');
    const stated = thingsToDo.items.find((item) => item.status === 'A');
    expect(asked && stated).toBeTruthy();
    if (!asked || !stated) return;

    const first = render(<ExperienceEntry item={asked} as="div" />);
    expect(first.getByText(askUsLabel)).toBeTruthy();
    expect(first.getByRole('heading', { level: 3 }).textContent).toBe(asked.title);
    expect(first.getByText(asked.text)).toBeTruthy();
    first.unmount();

    const second = render(<ExperienceEntry item={stated} as="div" />);
    expect(second.queryByText(askUsLabel)).toBeNull();
  });
});

describe('OnwardLinks and the trail', () => {
  it('only leads to pages the site has', () => {
    const paths = new Set(publicRoutes.map((route) => route.path));
    for (const [id, target] of Object.entries(ONWARD_TARGETS)) {
      expect(paths.has(target.href), `${id}: ${target.href}`).toBe(true);
      expect(target.text.length).toBeGreaterThan(0);
    }
  });

  it('names each link as the navigation names the page', () => {
    render(<OnwardLinks to={['stay', 'location', 'enquire']} />);
    const nav = screen.getByRole('navigation', { name: 'Keep looking' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/stay', '/location', '/enquire']);
    expect(within(nav).getByRole('link', { name: /^Finding us/ })).toBeTruthy();
    expect(
      within(nav).getByRole('link', { name: new RegExp(`^${site.enquire.label}`) }),
    ).toBeTruthy();
  });

  it('builds the trail from the home page with the navigation label', () => {
    expect(trailTo('/estate')).toEqual([
      { name: 'Home', path: '/' },
      { name: 'The estate', path: '/estate' },
    ]);
    expect(trailTo('/privacy', 'Privacy')[1]).toEqual({ name: 'Privacy', path: '/privacy' });
    expect(toCrumbs(trailTo('/location'))).toEqual([
      { label: 'Home', href: '/' },
      { label: 'Finding us' },
    ]);
  });
});
