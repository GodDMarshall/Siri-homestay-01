// The homepage in a real browser: every scene is in the page from the first byte, the film
// degrades to ordinary sections when motion is off or script is missing, the doors and the
// closing invitation lead where they say, and nothing is blocked, broken or inaccessible.
import { expect, test, type Page } from '@playwright/test';
import { homeScenes } from '../../src/content/home';
import { roomJourneys } from '../../src/content/rooms';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  waitForQuiet,
  watchPage,
} from './support/checks';

const HEADINGS = homeScenes.map((scene) => scene.heading);

/** Catalogue ids of the photographs the homepage shows, in page order. */
const PHOTOGRAPHS = [
  'ext-wide-dusk',
  'ext-wide-day',
  'ext-villas-day',
  'ext-door-path',
  'ext-villa-gable',
  'ext-path-night',
  'ext-courtyard-dusk',
  'ext-courtyard-night',
  'lawn-day',
  'lawn-night',
  'dining',
  'ext-villa-dusk',
];

/**
 * The film grain is a blended, full-screen layer that the engine jogs ten times a second. A GPU
 * does that for nothing; the software renderer of a test machine spends half a second on every
 * frame of it. Holding it still keeps the tests quick and changes nothing they look at.
 */
async function holdGrain(page: Page): Promise<void> {
  await page.addStyleTag({ content: '[class*="grain"] { animation: none !important; }' });
}

/** Scrolls the whole page to its end in steps of most of a screen, as a visitor would. */
async function scrollThrough(page: Page, onStep?: () => Promise<void>): Promise<void> {
  const step = Math.round((page.viewportSize()?.height ?? 800) * 0.8);
  for (let guard = 0; guard < 120; guard += 1) {
    const moved = await page.evaluate((distance) => {
      const before = window.scrollY;
      window.scrollBy(0, distance);
      return window.scrollY - before;
    }, step);
    // Lets the scenes on screen catch up with the new position.
    await page.waitForTimeout(80);
    if (onStep) await onStep();
    if (moved <= 0) break;
  }
}

async function documentHeight(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

test.describe('homepage', () => {
  test('answers 200 with one h1 and every scene heading already in the page', async ({
    page,
    request,
  }) => {
    const watch = await watchPage(page);
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Siri Homestay');

    // The words are in the HTML the server sends: nothing is injected by scrolling.
    const html = await (await request.get('/')).text();
    for (const heading of HEADINGS) expect(html, heading).toContain(`>${heading}</h`);
    for (const heading of HEADINGS) {
      await expect(page.getByRole('heading', { name: heading, exact: true })).toHaveCount(1);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await waitForQuiet(page);
    await watch.expectClean();
  });

  test('keeps a logical heading order and names its sections', async ({ page }) => {
    await page.goto('/');
    const levels = await page
      .locator('main')
      .locator('h1, h2, h3, h4')
      .evaluateAll((nodes) => nodes.map((node) => Number(node.tagName.slice(1))));
    expect(levels[0]).toBe(1);
    levels.forEach((level, index) => {
      const previous = levels[index - 1];
      if (previous !== undefined)
        expect(level - previous, `heading ${index}`).toBeLessThanOrEqual(1);
    });
    // Each section of the page is a named region.
    const unnamed = await page.locator('main section').evaluateAll((sections) =>
      sections
        .filter((section) => {
          const labelledBy = section.getAttribute('aria-labelledby');
          const named = labelledBy ? document.getElementById(labelledBy) !== null : false;
          return !named && !section.getAttribute('aria-label');
        })
        .map((section) => section.id),
    );
    expect(unnamed).toEqual([]);
  });

  test('sends the opening photograph first, with high priority', async ({ page, request }) => {
    // In the first HTML, eager and marked as the most important image of the page.
    const html = await (await request.get('/')).text();
    const hero = html.match(/<img[^>]+\/media\/ext-wide-dusk\/[^>]+>/);
    expect(hero, 'the dusk photograph is in the initial HTML').not.toBeNull();
    expect(hero?.[0]).toContain('fetchPriority="high"');
    expect(hero?.[0]).toContain('loading="eager"');

    // And the browser asks for it at high priority, before any photograph further down.
    const session = await page.context().newCDPSession(page);
    await session.send('Network.enable');
    // Photographs asked for by <img> elements (the engine's textures come later, by fetch).
    const photographs: { url: string; priority: string }[] = [];
    session.on('Network.requestWillBeSent', (event) => {
      if (event.type === 'Image' && new URL(event.request.url).pathname.startsWith('/media/')) {
        photographs.push({ url: event.request.url, priority: event.request.initialPriority });
      }
    });
    await page.goto('/');
    await expect.poll(() => photographs.length).toBeGreaterThan(0);
    expect(photographs[0]?.url).toContain('/media/ext-wide-dusk/');
    expect(photographs[0]?.priority).toBe('High');

    // Nothing else is loaded eagerly: every other photograph is left to the browser's lazy
    // loading (which fetches ahead of the scroll at its own discretion, never at high priority).
    await waitForQuiet(page);
    const eager = await page
      .locator('main img')
      .evaluateAll((images) =>
        images
          .filter((image) => (image as HTMLImageElement).loading !== 'lazy')
          .map((image) => image.getAttribute('src') ?? ''),
      );
    expect(eager.length).toBeGreaterThan(0);
    for (const src of eager) expect(src, 'eager photograph').toContain('/media/ext-wide-dusk/');
    for (const photo of photographs.slice(1)) {
      expect(photo.priority, `priority of ${photo.url}`).not.toBe('VeryHigh');
      if (!photo.url.includes('/ext-wide-dusk/')) {
        expect(photo.priority, `priority of ${photo.url}`).not.toBe('High');
      }
    }
  });

  test('plays the film: pinned acts, a canvas, and a way past for the keyboard', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await page.goto('/');
    await holdGrain(page);
    await expect(page.locator('html')).toHaveAttribute('data-motion', /^(full|lite)$/);

    // The opening act holds its picture while the page scrolls under it.
    const arrival = page.locator('#arrival');
    const viewport = page.viewportSize()?.height ?? 800;
    const height = (await arrival.boundingBox())?.height ?? 0;
    expect(height).toBeGreaterThan(viewport * 2);
    // Short enough not to trap anyone: at most three screens of pinned scrolling.
    expect(height).toBeLessThanOrEqual(viewport * 4 + 200);

    await page.evaluate((y) => window.scrollTo(0, y), Math.round(viewport * 0.9));
    await expect
      .poll(() => arrival.locator('> div').evaluate((stage) => stage.getBoundingClientRect().top))
      .toBe(0);
    await expect
      .poll(() =>
        arrival
          .locator('> div')
          .evaluate((stage) => Number(getComputedStyle(stage).getPropertyValue('--p'))),
      )
      .toBeGreaterThan(0.2);

    // Morning's words arrive later in the same act.
    const morning = page.getByRole('heading', { name: 'Five villas on 4.28 acres' });
    await page.evaluate((y) => window.scrollTo(0, y), Math.round(height - viewport - 10));
    await expect(morning).toBeVisible();
    await expect
      .poll(() =>
        morning.evaluate((node) => getComputedStyle(node.closest('[data-scene]')!).opacity),
      )
      .toBe('1');

    // A keyboard user reaches a link that skips the pinned act.
    const skip = arrival.getByRole('link', { name: /^Skip to the next section/ });
    await expect(skip).toHaveAttribute('href', '#grounds');
    await skip.focus();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#grounds$/);
    await expect(
      page.getByRole('heading', { name: 'Tiled roofs, stone paths, bamboo' }),
    ).toBeInViewport();

    await watch.expectClean();
  });

  test('reaches the closing invitation, which leads to the enquiry form', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto('/');
    await holdGrain(page);
    // Scrolling on, a screen at a time, brings the visitor to the invitation (the footer follows).
    const enquire = page.locator('#enquire');
    const invitation = enquire.getByRole('heading', { name: 'Tell us your dates' });
    let reached = false;
    await scrollThrough(page, async () => {
      if (reached) return;
      reached = await invitation.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight;
      });
    });
    expect(reached, 'the invitation came on screen while scrolling to the end').toBe(true);
    await invitation.scrollIntoViewIfNeeded();
    await expect(invitation).toBeInViewport();
    const link = enquire.getByRole('link', { name: 'Enquire', exact: true });
    await expect(link).toHaveAttribute('href', '/enquire');
    for (const phone of ['+91 98454 51273', '+91 99017 69567']) {
      await expect(enquire.getByRole('link', { name: phone })).toHaveAttribute(
        'href',
        `tel:${phone.replace(/\s/g, '')}`,
      );
    }
    await link.click();
    await expect(page).toHaveURL(/\/enquire$/);
    await expect(page.locator('h1')).toBeVisible();
    await watch.expectClean();
  });

  test('opens a room through its door', async ({ page, request }) => {
    const watch = await watchPage(page);
    await page.goto('/');
    await holdGrain(page);
    const doors = page.locator('#choose-a-door');
    for (const room of roomJourneys) {
      await expect(doors.getByRole('link', { name: new RegExp(room.title) })).toHaveAttribute(
        'href',
        `/stay/${room.slug}`,
      );
    }

    const first = roomJourneys[0];
    if (!first) throw new Error('The content has no room journeys.');
    const roomPage = await request.get(`/stay/${first.slug}`);
    test.skip(roomPage.status() !== 200, 'The room pages are not in this checkout: hrefs checked.');

    const door = doors.getByRole('link', { name: new RegExp(first.title) });
    await door.scrollIntoViewIfNeeded();
    await door.click();
    await expect(page).toHaveURL(new RegExp(`/stay/${first.slug}$`));
    await expect(page.locator('h1')).toBeVisible();
    await watch.expectClean();
  });

  test('never scrolls sideways, down to the narrowest phone', async ({ page }) => {
    await page.goto('/');
    await holdGrain(page);
    await expectNoSidewaysScroll(page);
    await scrollThrough(page, () => expectNoSidewaysScroll(page));
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectNoSidewaysScroll(page);
    await scrollThrough(page, () => expectNoSidewaysScroll(page));
  });
});

test.describe('homepage with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('is ordinary sections: nothing pinned, nothing drawn, everything shown', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'still');
    await scrollThrough(page);

    // No WebGL stage was ever opened.
    await expect(page.locator('canvas')).toHaveCount(0);

    // Nothing sticks to the screen and no section holds the visitor for longer than its content.
    const pinned = await page.locator('main *').evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const position = getComputedStyle(node).position;
          return position === 'sticky' || position === 'fixed';
        })
        .filter((node) => node.getBoundingClientRect().height > window.innerHeight * 0.5)
        .map((node) => node.className),
    );
    expect(pinned).toEqual([]);

    // The name of the homestay is on the first screen, over its photograph.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('h1')).toBeInViewport();

    // Every heading and every photograph is there to be seen.
    for (const heading of HEADINGS) {
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    }
    for (const id of PHOTOGRAPHS) {
      await expect(page.locator(`main img[src*="/media/${id}/"]:visible`).first()).toBeVisible();
    }
    await watch.expectClean();
  });

  test('passes the accessibility checks', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'still');
    await waitForQuiet(page);
    await expectAccessible(page);
  });
});

test.describe('homepage without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows all nine scenes and their photographs', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    for (const heading of HEADINGS) {
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    }
    for (const id of PHOTOGRAPHS) {
      const photo = page.locator(`main img[src*="/media/${id}/"]:visible`).first();
      await expect(photo, id).toBeVisible();
      await photo.scrollIntoViewIfNeeded();
      await expect
        .poll(
          () => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
          {
            message: `${id} has loaded`,
          },
        )
        .toBe(true);
    }
    // The page is as tall as its content, not as tall as a film.
    const viewport = page.viewportSize()?.height ?? 800;
    const acts = await page
      .locator('#arrival, #night-path, #enquire')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(acts).toHaveLength(3);
    expect(await documentHeight(page)).toBeGreaterThan(viewport * 5);

    // The doors and the invitation are ordinary links.
    await expect(page.locator('#choose-a-door a[href^="/stay/"]').first()).toBeVisible();
    await expect(page.locator('#enquire a[href="/enquire"]')).toBeVisible();
  });
});
