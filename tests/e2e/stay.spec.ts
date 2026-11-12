// The Stay pages in a browser: /stay and the three room journeys load, read well without motion
// and without JavaScript, and the doorway takes the visitor from a door card to the right room.
import { expect, test, type Page } from '@playwright/test';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  waitForQuiet,
  watchPage,
} from './support/checks';

const ROOMS = [
  { slug: 'timber-room', title: 'The Timber Room', hero: 'timber-bed', door: 'ext-door-path' },
  { slug: 'garden-room', title: 'The Garden Room', hero: 'garden-bed', door: 'ext-entrance' },
  { slug: 'white-room', title: 'The White Room', hero: 'white-bed', door: 'ext-path-night' },
] as const;

const PAGES = ['/stay', ...ROOMS.map((room) => `/stay/${room.slug}`)];

/** The engine ends every transition 2.5 s after the click at the latest; allow for a slow machine. */
const DOORWAY_LIMIT_MS = 2_500;
const DOORWAY_SLACK_MS = 2_500;

const overlay = (page: Page) => page.locator('[data-doorway-overlay]');
const heroImage = (page: Page) => page.locator('[data-doorway-hero] img').first();

async function expectHeroOf(page: Page, room: (typeof ROOMS)[number]): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`/stay/${room.slug}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(room.title);
  await expect(heroImage(page)).toBeVisible();
  const source = await heroImage(page).evaluate(
    (image: HTMLImageElement) => image.currentSrc || image.src,
  );
  expect(new URL(source).pathname).toContain(`/media/${room.hero}/`);
}

test.describe('still presentation', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const path of PAGES) {
    test(`${path} loads, has one h1 and passes the accessibility checks`, async ({ page }) => {
      const watch = await watchPage(page);
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await waitForQuiet(page);

      await expect(page.locator('html')).toHaveAttribute('data-motion', 'still');
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('main h1')).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectAccessible(page);
      await watch.expectClean();
    });
  }

  test('headings go down the outline one level at a time', async ({ page }) => {
    for (const path of PAGES) {
      await page.goto(path);
      const levels = await page
        .locator('main :is(h1, h2, h3, h4)')
        .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName.slice(1))));
      expect(levels[0], path).toBe(1);
      for (let index = 1; index < levels.length; index += 1) {
        const step = (levels[index] ?? 0) - (levels[index - 1] ?? 0);
        expect(step, `${path}: heading ${index + 1}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('a door card is an ordinary link: no overlay, and the room page opens', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto('/stay');
    await waitForQuiet(page);
    const room = ROOMS[1];
    const card = page.locator(`a[data-door-link][href="/stay/${room.slug}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expectHeroOf(page, room);
    await expect(overlay(page)).toHaveCount(0);
    await watch.expectClean();
  });

  test('every scene is an ordinary section with its words and photographs', async ({ page }) => {
    await page.goto('/stay/timber-room');
    await waitForQuiet(page);
    // Nothing is pinned: no part of the page is taller than its content needs for scrolling.
    for (const text of [
      'The bed under the timber ceiling',
      'The door',
      'From the other side',
      'The window wall',
      'Wardrobe and dressing table',
      'The bathroom',
    ]) {
      await expect(page.getByRole('heading', { name: text, exact: true })).toBeVisible();
    }
    const photographs = await page
      .locator('main img')
      .evaluateAll((images) =>
        images.map((image) => new URL((image as HTMLImageElement).src).pathname.split('/')[2]),
      );
    for (const id of [
      'timber-bed',
      'ext-door-path',
      'timber-bed-side',
      'timber-window',
      'timber-wardrobe',
      'bath-beige',
    ]) {
      expect(photographs, id).toContain(id);
    }
  });
});

test.describe('with motion', () => {
  test('room pages load without errors and without sideways scroll', async ({ page }) => {
    const watch = await watchPage(page);
    for (const path of PAGES) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await waitForQuiet(page);
      await expect(page.locator('html')).toHaveAttribute('data-motion', /^(full|lite)$/);
      await expect(page.locator('h1')).toHaveCount(1);
      await expectNoSidewaysScroll(page);
    }
    await watch.expectClean();
  });

  test('/stay and a room page pass the accessibility checks with motion on', async ({ page }) => {
    for (const path of ['/stay', '/stay/garden-room']) {
      await page.goto(path);
      await waitForQuiet(page);
      // Let the opening settle: axe measures the colours it finds at that moment.
      await page.waitForTimeout(1_600);
      await expectAccessible(page);
    }
  });

  for (const room of ROOMS) {
    test(`the ${room.slug} door on /stay leads through the doorway to its room`, async ({
      page,
    }) => {
      const watch = await watchPage(page);
      await page.goto('/stay');
      await waitForQuiet(page);
      const card = page.locator(`a[data-door-link][href="/stay/${room.slug}"]`);
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator('img')).toBeVisible();

      await card.click({ noWaitAfter: true });
      await expect(overlay(page)).toHaveCount(1);
      await expect(overlay(page)).toHaveCount(0, { timeout: DOORWAY_LIMIT_MS + DOORWAY_SLACK_MS });

      await expectHeroOf(page, room);
      // The page under the overlay is the room, at its top, with focus on its heading.
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
      // And the title, which waits for the overlay to let go, has come in.
      await expect(page.locator('[data-room-hero]')).toHaveAttribute('data-arrival', 'in');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await watch.expectClean();
    });
  }

  test('Escape during the transition ends it and leaves the page usable', async ({ page }) => {
    const watch = await watchPage(page);
    await page.goto('/stay');
    await waitForQuiet(page);
    const room = ROOMS[0];
    const card = page.locator(`a[data-door-link][href="/stay/${room.slug}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click({ noWaitAfter: true });
    await expect(overlay(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0, { timeout: 1_500 });

    await expectHeroOf(page, room);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    // Focus is not held anywhere: Tab moves on into the page.
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement?.tagName ?? '');
    expect(focused).toBe('A');
    // Scrolling is the browser's own and is not blocked.
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    expect(
      await page.evaluate(() => getComputedStyle(document.documentElement).overflowY),
    ).not.toBe('hidden');
    await watch.expectClean();
  });

  test('a door at the foot of a room page leads on to the next journey', async ({ page }) => {
    await page.goto('/stay/timber-room');
    await waitForQuiet(page);
    const next = ROOMS[1];
    const card = page.locator(`nav a[data-door-link][href="/stay/${next.slug}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click({ noWaitAfter: true });
    await expect(overlay(page)).toHaveCount(0, { timeout: DOORWAY_LIMIT_MS + DOORWAY_SLACK_MS });
    await expectHeroOf(page, next);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('keyboard users can skip the pinned scenes and reach everything', async ({ page }) => {
    await page.goto('/stay/timber-room');
    await waitForQuiet(page);
    const skip = page.getByRole('link', { name: 'Skip the walk through the room' });
    await skip.focus();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#details$/);
    await expect(page.getByRole('heading', { name: 'What this room has' })).toBeInViewport();
  });
});

test.describe('the content', () => {
  test('an unknown room answers 404', async ({ page }) => {
    const response = await page.goto('/stay/no-such-room');
    expect(response?.status()).toBe(404);
  });

  test('each room carries its own title, social image and enquiry link', async ({ page }) => {
    for (const room of ROOMS) {
      await page.goto(`/stay/${room.slug}`);
      await expect(page).toHaveTitle(new RegExp(`^${room.title} \\| Siri Homestay$`));
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        'content',
        new RegExp(`/media/og/${room.hero}\\.`),
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        new RegExp(`/stay/${room.slug}$`),
      );
      const enquire = page.locator('main section a', { hasText: /^Enquire$/ });
      await expect(enquire).toHaveAttribute('href', `/enquire?room=${room.slug}`);
      for (const phone of ['+919845451273', '+919901769567']) {
        await expect(page.locator(`main a[href="tel:${phone}"]`)).toHaveCount(1);
      }
      // The trail for search engines names the room.
      const trail = await page
        .locator('script[type="application/ld+json"]')
        .evaluateAll((scripts) => scripts.map((script) => script.textContent ?? ''));
      expect(
        trail.some((json) => json.includes('BreadcrumbList') && json.includes(room.title)),
      ).toBe(true);
    }
  });

  test('the doorway is claimed only as far as the content is sure', async ({ page }) => {
    await page.goto('/stay/timber-room');
    await expect(page.getByText('A doorway at Siri Homestay')).toBeVisible();
    await expect(
      page.getByText('We have not confirmed that it is the door of this room.'),
    ).toBeVisible();

    await page.goto('/stay/garden-room');
    await expect(
      page.getByText('This is likely the door of this room', { exact: false }),
    ).toBeVisible();
    await expect(page.getByText('A doorway at Siri Homestay')).toHaveCount(0);
  });

  test('the Garden Room says plainly that it has no bathroom photograph', async ({ page }) => {
    await page.goto('/stay/garden-room');
    const section = page.locator('section', {
      has: page.getByRole('heading', { name: 'The bathroom', exact: true }),
    });
    await expect(section).toContainText("We do not have a photograph of this room's bathroom.");
    await expect(section.locator('img')).toHaveCount(0);
  });

  test('the date of the photographs is given once on each page', async ({ page }) => {
    for (const path of PAGES) {
      await page.goto(path);
      await expect(
        page.getByText('The room photographs date from 2016.', { exact: false }),
      ).toHaveCount(1);
    }
  });

  test('the photograph strip opens the viewer and gives focus back', async ({ page }) => {
    await page.goto('/stay/white-room');
    await waitForQuiet(page);
    const thumbnails = page.locator('a[data-slide]');
    await expect(thumbnails).toHaveCount(4);
    await thumbnails.first().scrollIntoViewIfNeeded();
    await thumbnails.first().click();
    const viewer = page.getByRole('dialog');
    await expect(viewer).toBeVisible();
    await expect(viewer.locator('img')).toHaveAttribute('src', /\/media\/white-bed\//);
    await page.keyboard.press('ArrowRight');
    await expect(viewer.locator('img')).toHaveAttribute('src', /\/media\/white-dresser\//);
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(thumbnails.first()).toBeFocused();
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('/stay shows its words and the doors are links', async ({ page }) => {
    await page.goto('/stay');
    await waitForQuiet(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Siri Homestay has five villas.')).toBeVisible();
    for (const room of ROOMS) {
      const card = page.locator(`a[data-door-link][href="/stay/${room.slug}"]`);
      await expect(card).toHaveCount(1);
      await expect(card.getByRole('heading', { name: room.title })).toBeVisible();
      await expect(card.locator('img')).toHaveAttribute('src', new RegExp(`/media/${room.door}/`));
    }
    await expect(page.getByText('Double bed with a dark wood frame')).toBeVisible();
    await expect(page.getByText('How many guests does each villa sleep?')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('a door link opens the room, and the room reads from top to bottom', async ({ page }) => {
    await page.goto('/stay');
    await page.locator('a[data-door-link][href="/stay/white-room"]').click();
    await expect(page).toHaveURL(/\/stay\/white-room$/);
    // The stylesheets too: until they apply, a photograph is as wide as its file.
    await waitForQuiet(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The White Room');
    for (const text of [
      'The bed',
      'The path to the door',
      'Wardrobe and dressing table',
      'A bathroom at the homestay',
      'What this room has',
    ]) {
      await expect(page.getByRole('heading', { name: text, exact: true })).toBeVisible();
    }
    await expect(
      page.getByText('We have not confirmed that it is the door of this room.'),
    ).toBeVisible();
    await expect(page.locator('main section a', { hasText: /^Enquire$/ })).toHaveAttribute(
      'href',
      '/enquire?room=white-room',
    );
    await expect(page.locator('main img')).not.toHaveCount(0);
    await expectNoSidewaysScroll(page);
  });
});
