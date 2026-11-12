// The dashboard's frame: signing in and out, the navigation, Today, and the
// account page. Tests whose title carries @desktop-only change data and run
// once, on the desktop project; the rest also run at phone size.
import { expect, test, type Page } from '@playwright/test';
import {
  DASHBOARD_PATH,
  GENERIC_SIGN_IN_FAILURE,
  LOGIN_PATH,
  adminLogin,
  signIn,
  signOut,
  submitSignIn,
} from './support/admin';
import {
  expectAccessible,
  expectNoSidewaysScroll,
  waitForQuiet,
  watchPage,
} from './support/checks';

/** Every section of docs/ARCHITECTURE.md section 9, as the frame links to it. */
const SECTIONS: ReadonlyArray<{ label: string; path: string }> = [
  { label: 'Today', path: '/admin' },
  { label: 'Enquiries', path: '/admin/enquiries' },
  { label: 'Bookings', path: '/admin/reservations' },
  { label: 'Calendar', path: '/admin/calendar' },
  { label: 'Guests', path: '/admin/guests' },
  { label: 'Villas', path: '/admin/villas' },
  { label: 'Rates', path: '/admin/rates' },
  { label: 'Channels', path: '/admin/channels' },
  { label: 'Notices', path: '/admin/notifications' },
  { label: 'To confirm', path: '/admin/confirm' },
  { label: 'History', path: '/admin/audit' },
  { label: 'Settings', path: '/admin/settings' },
  { label: 'My account', path: '/admin/account' },
];

function pathOf(page: Page): string {
  const url = new URL(page.url());
  return url.pathname + url.search;
}

/** The navigation that is on screen: the rail on a wide window, the menu (opened here) on a phone. */
async function openNavigation(page: Page) {
  const rail = page.getByRole('navigation', { name: 'Dashboard', exact: true });
  if (await rail.isVisible()) return rail;
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  return menu.getByRole('navigation', { name: 'All sections' });
}

test.describe('signed out', () => {
  test('a visit to the dashboard lands on the sign-in page and remembers where it was going', async ({
    page,
  }) => {
    await page.goto(DASHBOARD_PATH);
    expect(pathOf(page)).toBe(`${LOGIN_PATH}?next=${encodeURIComponent('/admin')}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in to the dashboard');

    await page.goto('/admin/account');
    expect(pathOf(page)).toBe(`${LOGIN_PATH}?next=${encodeURIComponent('/admin/account')}`);
  });

  test('the sign-in page is private, labelled and accessible', async ({ page }) => {
    const watch = await watchPage(page);
    const response = await page.goto(LOGIN_PATH);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['x-robots-tag']).toContain('noindex');
    expect(response?.headers()['cache-control']).toContain('no-store');
    await waitForQuiet(page);

    await expect(page).toHaveTitle('Sign in | Siri Homestay dashboard');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // The logo is here; the public header and footer are not.
    await expect(page.getByRole('img', { name: 'Siri Homestay' })).toBeVisible();
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('contentinfo')).toHaveCount(0);

    await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'username');
    await expect(page.getByLabel('Password')).toHaveAttribute('autocomplete', 'current-password');
    await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password');
    await expect(page.getByText('Cannot get in?')).toBeVisible();

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('a wrong password and an unknown email get the same answer, and the password is not kept', async ({
    page,
  }) => {
    const { email } = adminLogin();
    await page.goto(LOGIN_PATH);

    await submitSignIn(page, { email, password: 'not-the-right-password-1' });
    const alert = page.getByRole('alert').filter({ hasText: 'do not match' });
    await expect(alert).toHaveText(GENERIC_SIGN_IN_FAILURE);
    await expect(page.getByLabel('Email')).toHaveValue(email);
    await expect(page.getByLabel('Password')).toHaveValue('');
    expect(pathOf(page)).toBe(LOGIN_PATH);

    await submitSignIn(page, {
      email: 'nobody.at.all@example.com',
      password: 'not-the-right-password-2',
    });
    await expect(alert).toHaveText(GENERIC_SIGN_IN_FAILURE);
    await expectAccessible(page);

    // Still closed.
    await page.goto(DASHBOARD_PATH);
    expect(new URL(page.url()).pathname).toBe(LOGIN_PATH);
  });

  test('a next address that leaves the dashboard is ignored', async ({ page }) => {
    await page.goto(`${LOGIN_PATH}?next=${encodeURIComponent('//example.com/admin')}`);
    await submitSignIn(page, adminLogin());
    await page.waitForURL((url) => url.pathname === DASHBOARD_PATH);
    expect(new URL(page.url()).host).toBe(new URL(test.info().project.use.baseURL ?? '').host);
  });

  test('signing in works without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      await page.goto(`${LOGIN_PATH}?next=${encodeURIComponent('/admin/account')}`);
      // Nothing typed: answered on the page, and not counted as an attempt.
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByText(GENERIC_SIGN_IN_FAILURE)).toBeVisible();

      await submitSignIn(page, adminLogin());
      await page.waitForURL((url) => url.pathname === '/admin/account');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('My account');
    } finally {
      await context.close();
    }
  });
});

test.describe('signed in', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('signing in reaches Today, and the sign-in page then leads straight back', async ({
    page,
  }) => {
    expect(pathOf(page)).toBe(DASHBOARD_PATH);
    await expect(page).toHaveTitle('Today | Siri Homestay dashboard');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today');

    await page.goto(LOGIN_PATH);
    expect(pathOf(page)).toBe(DASHBOARD_PATH);
  });

  test('Today answers the daily questions and passes the accessibility checks', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    const response = await page.goto(DASHBOARD_PATH);
    expect(response?.headers()['cache-control']).toContain('no-store');
    expect(response?.headers()['x-robots-tag']).toContain('noindex');
    await waitForQuiet(page);

    for (const heading of [
      'Waiting for an answer',
      'Arriving today',
      'Leaving today',
      'In house',
      'Next 14 nights',
      'Coming up',
    ]) {
      await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    }
    await expect(
      page.getByRole('list', { name: 'Today in figures' }).getByRole('link'),
    ).toHaveCount(4);

    // Fourteen nights, each readable as words: "... 2 of 5 villas taken, 3 free."
    const nights = page.getByRole('list', { name: /Villas taken on each/ }).getByRole('listitem');
    await expect(nights).toHaveCount(14);
    await expect(nights.first()).toContainText(/\d+ of \d+ villas? taken/);
    await expect(nights.first()).toContainText('tonight');

    // The main action, and the frame around it.
    await expect(page.getByRole('link', { name: 'New booking' })).toHaveAttribute(
      'href',
      '/admin/reservations/new',
    );
    await expect(page.locator('main#main')).toHaveAttribute('tabindex', '-1');

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('the skip link moves to the page content', async ({ page }) => {
    await page.goto(DASHBOARD_PATH);
    await waitForQuiet(page);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
  });

  test('the navigation lists every section, marks the open one, and no link ends in a server error', async ({
    page,
  }) => {
    const navigation = await openNavigation(page);
    for (const section of SECTIONS) {
      await expect(
        navigation.getByRole('link', { name: new RegExp(`^${section.label}`) }),
      ).toHaveAttribute('href', section.path);
    }
    await expect(navigation.getByRole('link')).toHaveCount(SECTIONS.length);
    await expect(navigation.locator('[aria-current="page"]')).toHaveText(/^Today/);

    const notBuiltYet: string[] = [];
    for (const section of SECTIONS) {
      const response = await page.goto(section.path);
      const status = response?.status() ?? 0;
      expect(status, `${section.path} answered ${status}`).toBeLessThan(500);
      // Whatever the answer, it is the dashboard that gives it: still signed in, frame in place.
      expect(new URL(page.url()).pathname).not.toBe(LOGIN_PATH);
      await expect(page.locator('main#main')).toBeVisible();
      if (status === 404) {
        notBuiltYet.push(section.path);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(
          'This page is not in the dashboard',
        );
      } else {
        expect(status).toBe(200);
      }
    }
    test.info().annotations.push({
      type: 'sections not built yet (404)',
      description: notBuiltYet.length > 0 ? notBuiltYet.join(', ') : 'none',
    });
  });

  test('the section a page belongs to is marked while that page is open', async ({ page }) => {
    await page.goto('/admin/account');
    const navigation = await openNavigation(page);
    await expect(navigation.locator('[aria-current]')).toHaveCount(1);
    await expect(navigation.locator('[aria-current="page"]')).toHaveText(/^My account/);
  });

  test('an address that is not in the dashboard answers 404 inside the frame', async ({ page }) => {
    const response = await page.goto('/admin/there-is-no-such-page/at-all');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'This page is not in the dashboard',
    );
    await expect(page.getByRole('link', { name: 'Go to Today' })).toBeVisible();
    await expectAccessible(page);
  });

  test('the account page shows who is signed in and passes the accessibility checks', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await page.goto('/admin/account');
    await waitForQuiet(page);
    const { email } = adminLogin();

    await expect(page).toHaveTitle('My account | Siri Homestay dashboard');
    const details = page.getByRole('region', { name: 'Your details' });
    await expect(details).toContainText(email);
    await expect(details).toContainText(/Owner|Manager/);
    await expect(page.getByLabel('Current password')).toHaveAttribute(
      'autocomplete',
      'current-password',
    );
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    // Nothing secret is ever part of the page.
    const html = await page.content();
    expect(html).not.toContain('$scrypt$');
    expect(html).not.toContain(adminLogin().password);

    await expectAccessible(page);
    await expectNoSidewaysScroll(page);
    await watch.expectClean();
  });

  test('a refused password change says why, under the field, and changes nothing', async ({
    page,
  }) => {
    await page.goto('/admin/account');
    await waitForQuiet(page);
    const form = page.getByRole('region', { name: 'Change your password' });

    // Too short: refused before anything else is looked at.
    await form.getByLabel('Current password').fill(adminLogin().password);
    await form.getByLabel('New password', { exact: true }).fill('short');
    await form.getByLabel('New password, once more').fill('different');
    await form.getByRole('button', { name: 'Change password' }).click();

    await expect(form.locator('[data-form-summary="error"]')).toBeVisible();
    await expect(form.locator('[data-form-summary="error"]')).toBeFocused();
    const repeat = form.getByLabel('New password, once more');
    await expect(repeat).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByText('The two new passwords are not the same.').first()).toBeVisible();
    // Passwords never come back from the server.
    await expect(form.getByLabel('Current password')).toHaveValue('');
    await expect(form.getByLabel('New password', { exact: true })).toHaveValue('');
    await expectAccessible(page);
  });

  test('the phone layout keeps the four main screens and the menu within reach', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'phone',
      'The bottom bar and the menu exist below 1024 px.',
    );
    await page.goto(DASHBOARD_PATH);
    await waitForQuiet(page);

    const quick = page.getByRole('navigation', { name: 'Most used' });
    await expect(quick.getByRole('link')).toHaveText([
      /Today/,
      /Enquiries/,
      /Bookings/,
      /Calendar/,
    ]);
    await expect(quick.locator('[aria-current="page"]')).toHaveText(/Today/);
    for (const target of await quick.locator('a').all()) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }

    // The menu: a modal dialog that starts on Close, lists everything, and closes with Escape.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Close' })).toBeFocused();
    await expect(
      menu.getByRole('navigation', { name: 'All sections' }).getByRole('link'),
    ).toHaveCount(SECTIONS.length);
    await expect(menu.getByText('Signed in as')).toBeAttached();
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();

    // "More" in the bottom bar opens the same menu; following a link closes it.
    await quick.getByRole('button', { name: 'More' }).click();
    await expect(menu).toBeVisible();
    await menu.getByRole('link', { name: /^My account/ }).click();
    await page.waitForURL((url) => url.pathname === '/admin/account');
    await expect(menu).toBeHidden();
  });

  test('the menu works without JavaScript', async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'The menu exists below 1024 px.');
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      await signIn(page);
      const menu = page.locator('#dashboard-menu');
      await expect(menu).toBeHidden();
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await expect(menu).toBeVisible();
      await menu.getByRole('link', { name: /^My account/ }).click();
      await page.waitForURL((url) => url.pathname === '/admin/account');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('My account');
      await expect(menu).toBeHidden();
    } finally {
      await context.close();
    }
  });

  test('a dashboard left open is read again when the person comes back to it', async ({ page }) => {
    await page.clock.install();
    await page.goto(DASHBOARD_PATH);
    await waitForQuiet(page);
    // Stand in for switching to another tab: the browser reports the page as hidden.
    await page.evaluate(() => {
      const state = { hidden: false };
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (state.hidden ? 'hidden' : 'visible'),
      });
      Object.assign(window, {
        setTabHidden(hidden: boolean) {
          state.hidden = hidden;
          document.dispatchEvent(new Event('visibilitychange'));
        },
      });
    });
    const setTabHidden = (hidden: boolean) =>
      page.evaluate((value) => {
        (window as unknown as { setTabHidden: (hidden: boolean) => void }).setTabHidden(value);
      }, hidden);
    const refreshes: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === DASHBOARD_PATH && request.headers().rsc) refreshes.push(url.pathname);
    });

    // A short look elsewhere changes nothing.
    await setTabHidden(true);
    await page.clock.fastForward('00:20');
    await setTabHidden(false);
    await page.waitForTimeout(500);
    expect(refreshes).toHaveLength(0);

    // Two minutes away: Today is fetched again, without a full reload.
    await setTabHidden(true);
    await page.clock.fastForward('02:00');
    await setTabHidden(false);
    await expect.poll(() => refreshes.length).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today');
  });

  test('signing out returns to the sign-in page and closes the dashboard again', async ({
    page,
  }) => {
    await signOut(page);
    expect(pathOf(page)).toBe(`${LOGIN_PATH}?signed-out=here`);
    await expect(page.getByText('You are signed out on this device.')).toBeVisible();

    // The browser's Back button does not bring the signed-in screen back.
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in to the dashboard');

    await page.goto(DASHBOARD_PATH);
    expect(pathOf(page)).toBe(`${LOGIN_PATH}?next=${encodeURIComponent('/admin')}`);
  });
});

test.describe('changing sessions and passwords @desktop-only', () => {
  // Several sign-ins each (password hashing is slow on purpose), and on a busy
  // machine without a graphics card a window can take long to draw its first page.
  test.slow();

  test('"Sign out everywhere" asks first, then ends every session @desktop-only', async ({
    page,
    browser,
  }) => {
    await signIn(page);
    // A second device, signed in as the same person. Once it is signed in, it is
    // asked for pages without drawing them: on a machine without a graphics card
    // the blurred backdrop of an open dialog keeps the browser busy for a while,
    // and a second window that had to draw a page would wait for it.
    const otherContext = await browser.newContext();
    try {
      await signIn(await otherContext.newPage());
      const otherDeviceAsks = () => otherContext.request.get('/admin/account', { maxRedirects: 0 });

      await page.getByRole('button', { name: 'Sign out everywhere' }).click();
      const dialog = page.getByRole('dialog', { name: 'Sign out on every device?' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('this one included');

      // Saying no changes nothing.
      await dialog.getByRole('button', { name: 'No, stay signed in' }).click();
      await expect(dialog).toBeHidden();
      expect((await otherDeviceAsks()).status()).toBe(200);

      await page.getByRole('button', { name: 'Sign out everywhere' }).click();
      await dialog.getByRole('button', { name: 'Yes, sign out everywhere' }).click();
      await page.waitForURL((url) => url.pathname === LOGIN_PATH);
      await expect(page.getByText('You are signed out on every device.')).toBeVisible();

      // The other device is sent to sign in again.
      const refused = await otherDeviceAsks();
      expect(refused.status()).toBe(307);
      expect(refused.headers().location).toContain(LOGIN_PATH);
    } finally {
      await otherContext.close();
    }
  });

  test('changing the password works, ends other sessions, and the old password stops working @desktop-only', async ({
    page,
    browser,
  }) => {
    const original = adminLogin();
    const replacement = `${original.password}-changed-${Date.now()}`;

    async function changePassword(target: Page, current: string, next: string): Promise<void> {
      await target.goto('/admin/account');
      await waitForQuiet(target);
      const form = target.getByRole('region', { name: 'Change your password' });
      await form.getByLabel('Current password').fill(current);
      await form.getByLabel('New password', { exact: true }).fill(next);
      await form.getByLabel('New password, once more').fill(next);
      await form.getByRole('button', { name: 'Change password' }).click();
    }

    await signIn(page);
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    let changed = false;
    try {
      await signIn(other);

      // The wrong current password is refused under its own field.
      await changePassword(page, 'this-is-not-my-password', replacement);
      const form = page.getByRole('region', { name: 'Change your password' });
      await expect(form.locator('[data-form-summary="error"]')).toContainText(
        'Your password was not changed.',
      );
      await expect(form.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true');
      await expect(
        form.getByText('The current password is not right. Nothing was changed.').first(),
      ).toBeVisible();

      // The right one goes through, and this device stays signed in.
      await changePassword(page, original.password, replacement);
      await expect(form.locator('[data-form-summary="success"]')).toContainText(
        'Your password is changed.',
      );
      changed = true;
      await page.goto(DASHBOARD_PATH);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today');

      // The other device has been signed out.
      await other.goto('/admin/account');
      expect(new URL(other.url()).pathname).toBe(LOGIN_PATH);

      // The old password no longer opens the door; the new one does.
      await submitSignIn(other, original);
      await expect(other.getByRole('alert').filter({ hasText: 'do not match' })).toHaveText(
        GENERIC_SIGN_IN_FAILURE,
      );
      await submitSignIn(other, { email: original.email, password: replacement });
      await other.waitForURL((url) => url.pathname !== LOGIN_PATH);
      expect(new URL(other.url()).pathname.startsWith(DASHBOARD_PATH)).toBe(true);
    } finally {
      // Put the original password back, so that every later test can sign in.
      if (changed) {
        await changePassword(page, replacement, original.password);
        await expect(
          page
            .getByRole('region', { name: 'Change your password' })
            .locator('[data-form-summary="success"]'),
        ).toBeVisible();
      }
      await otherContext.close();
    }

    // Proof that the way in is as it was.
    const checkContext = await browser.newContext();
    try {
      await signIn(await checkContext.newPage());
    } finally {
      await checkContext.close();
    }
  });
});
