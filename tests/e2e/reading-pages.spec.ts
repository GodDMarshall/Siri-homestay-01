// The reading pages: estate, experiences, gallery, location, contact and privacy.
// They render from src/content alone, so none of these tests needs the database.
import { expect, test, type Page } from '@playwright/test';
import { experienceSections } from '../../src/content/experiences';
import { directions, nearbyPlaces, roadSketch } from '../../src/content/location';
import { privacyNotice } from '../../src/content/policies';
import { site } from '../../src/content/site';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  waitForQuiet,
  watchPage,
} from './support/checks';

interface ReadingPage {
  path: string;
  /** The page's h1. */
  heading: string;
  /** The page's name in the breadcrumb trail and in the browser's title. */
  name: string;
}

const PAGES: ReadingPage[] = [
  { path: '/estate', heading: 'Five villas on 4.28 acres', name: 'The estate' },
  { path: '/experiences', heading: 'What there is to eat and do', name: 'Food and days' },
  { path: '/gallery', heading: 'The homestay in photographs', name: 'Gallery' },
  { path: '/location', heading: 'At Joladal Circle, on Mallanduru Road', name: 'Finding us' },
  { path: '/contact', heading: 'Talk to us', name: 'Contact' },
  { path: '/privacy', heading: 'What the enquiry form collects, and why', name: 'Privacy' },
];

/** The development server adds its own indicator to the page; it is not part of the site. */
const NOT_THE_SITE = ['nextjs-portal'];

const thumbnails = (page: Page) => page.locator('main a[data-slide]');
const lightbox = (page: Page) => page.getByRole('dialog', { name: 'Photograph viewer' });

/**
 * Closing the viewer from inside steps back over the history entry it added. That step is
 * not instant: wait for it before the test itself moves through the history or leaves the page.
 */
async function viewerHistorySettled(page: Page): Promise<void> {
  await page.waitForFunction(
    () => !(window.history.state as { shLightbox?: boolean } | null)?.shLightbox,
  );
}

/** Scrolls through the page so that every lazy photograph has loaded before it is examined. */
async function loadWholePage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const step = window.innerHeight;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
  });
  await waitForQuiet(page);
}

for (const { path, heading, name } of PAGES) {
  test.describe(`${path}`, () => {
    test('loads, has one h1, passes the accessibility checks and stays inside the window', async ({
      page,
    }) => {
      const watch = await watchPage(page);
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);

      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page).toHaveTitle(`${name} | ${site.name}`);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        new RegExp(`${path}$`),
      );

      // The trail, in sight and as structured data.
      const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
      await expect(crumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
      await expect(crumbs.locator('[aria-current="page"]')).toHaveText(name);
      const structured = await page.locator('script[type="application/ld+json"]').allTextContents();
      const trail = structured
        .map((text) => JSON.parse(text) as { '@type': string; itemListElement?: unknown[] })
        .find((data) => data['@type'] === 'BreadcrumbList');
      expect(trail?.itemListElement).toHaveLength(2);

      await loadWholePage(page);
      await expectAccessible(page, { exclude: NOT_THE_SITE });
      await expectNoSidewaysScroll(page);
      await watch.expectClean();
    });

    test('keeps its headings in order and ends with a way onward', async ({ page }) => {
      await page.goto(path);
      const levels = await page
        .locator('main :is(h1, h2, h3, h4)')
        .evaluateAll((nodes) => nodes.map((node) => Number(node.tagName.slice(1))));
      expect(levels[0]).toBe(1);
      levels.forEach((level, index) => {
        const previous = levels[index - 1] ?? 1;
        expect(level - previous, `heading ${index + 1} skips a level`).toBeLessThanOrEqual(1);
      });

      // The last block of the page leads somewhere: related pages, or the enquiry.
      const lastBlock = page.locator('main > :is(section, nav, article)').last();
      const onward = await lastBlock
        .getByRole('link')
        .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
      expect(onward.some((href) => href.startsWith('/'))).toBe(true);
    });

    test('fits a 320 px window', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await loadWholePage(page);
      await expectNoSidewaysScroll(page);
    });
  });
}

test.describe('without scripting', () => {
  test.use({ javaScriptEnabled: false });

  for (const { path, heading } of PAGES) {
    test(`${path} is complete`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.locator('main')).toContainText(/\S/);
      await expect(page.getByRole('contentinfo')).toBeVisible();
    });
  }

  test('the gallery filter is a set of links the server answers', async ({ page }) => {
    await page.goto('/gallery');
    await expect(thumbnails(page)).toHaveCount(30);

    await page
      .getByRole('navigation', { name: 'Filter photographs' })
      .getByRole('link', { name: /^Bathroom/ })
      .click();
    await expect(page).toHaveURL(/\/gallery\?tag=bathroom$/);
    await expect(thumbnails(page)).toHaveCount(3);
    await expect(
      page.getByRole('navigation', { name: 'Filter photographs' }).getByRole('status'),
    ).toHaveText('Showing 3 of 30 photographs: Bathroom.');
  });

  test('each thumbnail leads to its largest JPEG', async ({ page, request }) => {
    await page.goto('/gallery?tag=lawn');
    const hrefs = await thumbnails(page).evaluateAll((links) =>
      links.map((link) => link.getAttribute('href') ?? ''),
    );
    expect(hrefs).toHaveLength(6);
    for (const href of hrefs) expect(href).toMatch(/^\/media\/[a-z0-9-]+\/\d+\.[0-9a-f]+\.jpg$/);

    const first = hrefs[0] ?? '';
    const photograph = await request.get(first);
    expect(photograph.status()).toBe(200);
    expect(photograph.headers()['content-type']).toContain('image/jpeg');

    await thumbnails(page).first().click();
    await expect(page).toHaveURL(new RegExp(`${first.replace(/\./g, '\\.')}$`));
  });

  test('the road sketch, its words and the directions are all there', async ({ page }) => {
    await page.goto('/location');
    await expect(page.getByRole('img', { name: /Road sketch/ })).toBeVisible();
    await page.getByText('Read the sketch in words').click();
    await expect(page.getByText(roadSketch.roads[0]?.description ?? '')).toBeVisible();
  });
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const { path, heading } of PAGES) {
    test(`${path} shows everything at once`, async ({ page }) => {
      const watch = await watchPage(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await watch.expectClean();
    });
  }

  test('the lightbox still opens and closes', async ({ page }) => {
    await page.goto('/gallery');
    await waitForQuiet(page);
    await thumbnails(page).first().focus();
    await page.keyboard.press('Enter');
    await expect(lightbox(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lightbox(page)).toBeHidden();
  });
});

test.describe('gallery', () => {
  test('shows all thirty photographs, each with its caption', async ({ page }) => {
    await page.goto('/gallery');
    await expect(thumbnails(page)).toHaveCount(30);
    await expect(page.locator('main figure figcaption')).toHaveCount(30);
    await expect(page.getByRole('heading', { level: 2, name: 'Outside' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Inside' })).toBeVisible();
  });

  test('filtering by tag changes the set', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto('/gallery');
    await waitForQuiet(page);
    const filters = page.getByRole('navigation', { name: 'Filter photographs' });
    await expect(filters.getByRole('link', { name: /^All/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const summary = filters.getByRole('status');
    await expect(summary).toHaveText('Showing all 30 photographs.');

    await filters.getByRole('link', { name: /^Night/ }).click();
    await expect(page).toHaveURL(/\/gallery\?tag=night$/);
    await expect(thumbnails(page)).toHaveCount(4);
    await expect(filters.getByRole('link', { name: /^Night/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(filters.getByRole('link', { name: /^All/ })).not.toHaveAttribute('aria-current');
    await expect(summary).toHaveText('Showing 4 of 30 photographs: Night.');
    await expect(page.getByRole('heading', { level: 2, name: 'Night' })).toBeVisible();

    await filters.getByRole('link', { name: /^Parking/ }).click();
    await expect(thumbnails(page)).toHaveCount(3);

    await filters.getByRole('link', { name: /^All/ }).click();
    await expect(page).toHaveURL(/\/gallery$/);
    await expect(thumbnails(page)).toHaveCount(30);
    await watch.expectClean();
  });

  test('an unknown tag shows everything', async ({ page }) => {
    const response = await page.goto('/gallery?tag=pond');
    expect(response?.status()).toBe(200);
    await expect(thumbnails(page)).toHaveCount(30);
  });

  test('the lightbox works from the keyboard and gives focus back', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto('/gallery');
    await waitForQuiet(page);

    const opener = thumbnails(page).nth(1);
    const caption = (await opener.locator('xpath=ancestor::figure/figcaption').textContent()) ?? '';
    await opener.focus();
    await page.keyboard.press('Enter');

    const dialog = lightbox(page);
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/gallery$/);
    const status = dialog.locator('[aria-live="polite"]');
    await expect(status).toHaveText(`Photograph 2 of 30: ${caption}`);
    await expect(dialog.getByRole('img')).toBeVisible();
    await expect(dialog.locator('figcaption')).toHaveText(caption);

    // Focus is inside the viewer, and Tab cannot take it out.
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
    for (let press = 0; press < 7; press += 1) {
      await page.keyboard.press('Tab');
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest('dialog[open]'))),
      ).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.evaluate(() => Boolean(document.activeElement?.closest('dialog[open]'))),
    ).toBe(true);

    // The arrow keys turn the pages and the position is announced.
    await page.keyboard.press('ArrowRight');
    await expect(status).toContainText('Photograph 3 of 30: ');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(status).toContainText('Photograph 1 of 30: ');
    await page.keyboard.press('ArrowLeft');
    await expect(status).toContainText('Photograph 30 of 30: ');
    await page.keyboard.press('Home');
    await expect(status).toContainText('Photograph 1 of 30: ');

    // So do the two buttons.
    await dialog.getByRole('button', { name: 'Next photograph' }).click();
    await expect(status).toContainText('Photograph 2 of 30: ');
    await dialog.getByRole('button', { name: 'Previous photograph' }).click();
    await expect(status).toContainText('Photograph 1 of 30: ');

    await expectAccessible(page, { exclude: NOT_THE_SITE });

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await watch.expectClean();
  });

  test('the close button closes the lightbox and a filtered set has its own count', async ({
    page,
  }) => {
    await page.goto('/gallery?tag=bathroom');
    await waitForQuiet(page);
    const opener = thumbnails(page).first();
    await opener.click();
    const dialog = lightbox(page);
    await expect(dialog.locator('[aria-live="polite"]')).toContainText('Photograph 1 of 3: ');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('going back closes the lightbox and stays in the gallery', async ({ page }) => {
    await page.goto('/estate');
    await page.goto('/gallery?tag=lawn');
    await waitForQuiet(page);
    const opener = thumbnails(page).nth(2);
    const dialog = lightbox(page);

    await opener.click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/gallery\?tag=lawn$/);
    await expect(thumbnails(page)).toHaveCount(6);
    await expect(opener).toBeFocused();

    // Closed from inside, the viewer leaves no entry behind: going back now leaves the gallery.
    await opener.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await viewerHistorySettled(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/estate$/);
  });

  test('a set of one photograph has no previous and next buttons', async ({ page }) => {
    await page.goto('/gallery?tag=dining');
    await waitForQuiet(page);
    await thumbnails(page).first().click();
    const dialog = lightbox(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button')).toHaveCount(1);
  });

  test('thumbnails hold their place while they load', async ({ page }) => {
    // Every photograph is kept waiting, so the page is measured with none of them loaded.
    await page.route('**/media/**', () => new Promise<void>(() => {}));
    await page.goto('/gallery', { waitUntil: 'domcontentloaded' });
    await expect(thumbnails(page)).toHaveCount(30);
    const boxes = await thumbnails(page).evaluateAll((links) =>
      links.map((link) => {
        const img = link.querySelector('img');
        const box = link.getBoundingClientRect();
        return {
          loaded: Boolean(img?.complete && img.naturalWidth > 0),
          width: box.width,
          height: box.height,
          ratio: Number(img?.getAttribute('width')) / Number(img?.getAttribute('height')),
        };
      }),
    );
    for (const box of boxes) {
      expect(box.loaded).toBe(false);
      expect(box.height).toBeGreaterThan(40);
      expect(box.width / box.height).toBeCloseTo(box.ratio, 1);
    }
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('no photograph is shown beyond its limit, however wide the window @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 2560, height: 1600 });

    // A phone photograph never goes above its own 1,600 px.
    await page.goto('/gallery?tag=parking');
    await waitForQuiet(page);
    await thumbnails(page).nth(1).click();
    const shown = lightbox(page).getByRole('img');
    await expect(shown).toBeVisible();
    expect((await shown.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1600);
    await page.keyboard.press('Escape');
    await expect(lightbox(page)).toBeHidden();
    await viewerHistorySettled(page);

    // A 2016 photograph across the page stops at one and a half times its pixel width.
    await page.goto('/estate');
    const band = page.locator('main figure').first().locator('img');
    await expect(band).toBeVisible();
    const naturalWidth = 1292;
    expect((await band.boundingBox())?.width ?? 0).toBeLessThanOrEqual(naturalWidth * 1.5);
  });
});

test.describe('experiences', () => {
  test('marks every item from an older page with "Ask us" and explains the badge once', async ({
    page,
  }) => {
    await page.goto('/experiences');
    const items = experienceSections.flatMap((section) => section.items);
    const asked = items.filter((item) => item.status === 'B');
    expect(asked.length).toBeGreaterThan(0);

    for (const item of items) {
      const entry = page.locator('main :is(li, div)', {
        has: page.getByRole('heading', { level: 3, name: item.title, exact: true }),
      });
      await expect(entry.last().getByText('Ask us', { exact: true })).toHaveCount(
        item.status === 'B' ? 1 : 0,
      );
    }
    await expect(page.getByText('Ask us when you enquire', { exact: true })).toHaveCount(1);
    await expect(page.locator('main')).not.toContainText(/guarantee/i);
  });
});

test.describe('location', () => {
  test('the sketch has an accessible name, a label and a text alternative', async ({ page }) => {
    await page.goto('/location');
    const sketch = page.getByRole('img', { name: /Road sketch.*Sketch, not to scale/ });
    await expect(sketch).toHaveCount(1);
    await expect(sketch).toBeVisible();
    await expect(sketch).toHaveAccessibleDescription(roadSketch.summary);
    await expect(
      page.locator('main').getByText('Sketch, not to scale', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(roadSketch.caption)).toBeVisible();

    // The roads in words, opened from the keyboard.
    const words = page.locator('main details');
    await words.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(words.getByRole('listitem')).toHaveText(
      roadSketch.roads.map((road) => road.description),
    );
  });

  test('the maps link opens another website in a new tab and says so', async ({ page }) => {
    await page.goto('/location');
    const link = page.locator('main').getByRole('link', { name: /maps search/i });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', site.mapsSearchUrl);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /\bnoopener\b/);
    await expect(link).toHaveAccessibleName(/opens another website/i);
    await expect(
      page.locator('main').getByText('Opens another website in a new tab.'),
    ).toBeVisible();
  });

  test('has the address and the directions, and no map, coordinates or distances', async ({
    page,
  }) => {
    await page.goto('/location');
    const main = page.locator('main');
    for (const line of site.address.lines) {
      await expect(main.locator('address').getByText(line, { exact: true })).toBeVisible();
    }
    await expect(
      main.getByRole('list', { name: directions.heading }).getByRole('listitem'),
    ).toContainText(directions.steps.map((step) => step.text));
    await expect(page.locator('iframe')).toHaveCount(0);

    const text = await main.innerText();
    expect(text).not.toMatch(/\d{1,2}\.\d{3,}\s*°?\s*[NS]?\s*,\s*\d{1,3}\.\d{3,}/);
    expect(text).not.toMatch(/\b\d+(\.\d+)?\s*(km|kilometres?|kilometers?|miles?)\b/i);
  });

  test('names the nearby places, with one travel time and no other', async ({ page }) => {
    await page.goto('/location');
    const main = page.locator('main');
    for (const place of nearbyPlaces.places) {
      await expect(main.getByRole('heading', { level: 3, name: place.name })).toBeVisible();
    }
    await expect(main.getByText('About a 30-minute drive', { exact: true })).toHaveCount(1);
    const asked = nearbyPlaces.places.filter((place) => place.status === 'B').length;
    await expect(main.getByText('Ask us', { exact: true })).toHaveCount(asked);
    expect(await main.innerText()).not.toMatch(/\b\d+\s*(hours?|hrs?)\b/i);
  });

  test('shows the parking photographs under arriving', async ({ page }) => {
    await page.goto('/location#arriving');
    const arriving = page.locator('#arriving');
    await expect(arriving.locator('img')).toHaveCount(2);
    await expect(arriving.locator('img[src*="/media/parking-a/"]')).toHaveCount(1);
    await expect(arriving.locator('img[src*="/media/parking-b/"]')).toHaveCount(1);
  });
});

test.describe('contact', () => {
  test('gives both phone numbers as tel: links in E.164 form', async ({ page }) => {
    await page.goto('/contact');
    const main = page.locator('main');
    expect(site.contact.phones).toHaveLength(2);
    for (const phone of site.contact.phones) {
      expect(phone.tel).toMatch(/^\+91\d{10}$/);
      const link = main.locator(`a[href="tel:${phone.tel}"]`).filter({ hasText: phone.display });
      await expect(link.first()).toBeVisible();
    }
    const hrefs = await main
      .locator('a[href^="tel:"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    for (const href of hrefs) expect(href).toMatch(/^tel:\+91\d{10}$/);
    await expect(main.getByText(`Ask for ${site.contact.person}.`)).toBeVisible();
  });

  test('gives the email address, the postal address and a route to the enquiry form', async ({
    page,
  }) => {
    await page.goto('/contact');
    const main = page.locator('main');
    await expect(main.locator(`a[href="mailto:${site.contact.email}"]`)).toBeVisible();
    for (const line of site.address.lines) {
      await expect(main.locator('address').getByText(line, { exact: true })).toBeVisible();
    }
    const enquire = main.getByRole('link', { name: site.enquire.label, exact: true });
    await expect(enquire.first()).toHaveAttribute('href', site.enquire.href);
    await expect(main.getByText('No payment is taken on this website.')).toBeVisible();
  });

  test('has no WhatsApp link while no number is set', async ({ page }) => {
    test.skip(site.contact.whatsapp !== null, 'a WhatsApp number has been confirmed');
    await page.goto('/contact');
    await expect(page.locator('a[href*="wa.me"], a[href*="whatsapp" i]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /whatsapp/i })).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/whatsapp/i);
  });
});

test.describe('privacy', () => {
  test('is a document with every section of the notice and the date it was reviewed', async ({
    page,
  }) => {
    await page.goto('/privacy');
    const main = page.locator('main');
    await expect(main.locator('time')).toHaveAttribute('datetime', privacyNotice.lastReviewed);
    await expect(main.locator('time')).toHaveText(privacyNotice.lastReviewedLabel);

    for (const section of privacyNotice.sections) {
      await expect(main.locator(`h2#${section.id}`)).toHaveText(section.heading);
    }
    const collected = privacyNotice.sections.flatMap((section) => section.items ?? []);
    await expect(main.locator('dl dt')).toHaveText(collected.map((item) => item.label));

    // The contents list jumps to its section.
    const last = privacyNotice.sections.at(-1);
    await main
      .getByRole('navigation', { name: 'On this page' })
      .getByRole('link', { name: last?.heading })
      .click();
    await expect(page).toHaveURL(new RegExp(`#${last?.id}$`));
    await expect(main.locator(`h2#${last?.id}`)).toBeInViewport();
  });

  test('says how to reach the homestay about the details', async ({ page }) => {
    await page.goto('/privacy');
    const main = page.locator('main');
    for (const phone of privacyNotice.contact.phones) {
      await expect(main.locator(`a[href="tel:${phone.tel}"]`)).toBeVisible();
    }
    await expect(main.locator(`a[href="mailto:${privacyNotice.contact.email}"]`)).toBeVisible();
  });
});
